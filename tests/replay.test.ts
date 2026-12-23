import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { benchmarks } from "../src/contracts.ts";
import { ledger } from "../src/ledger.ts";
import { hunt } from "../src/schedule.ts";

function fixture(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "detectra-replay-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return { root, seed: 42, size: 1, rounds: 1, runId: "baseline" };
}

test("a failed callback seals its cursor even if the caller keeps invoking it", (t) => {
	const { root } = fixture(t);
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	db.exec("CREATE TABLE events(seq INTEGER PRIMARY KEY,line TEXT NOT NULL)");
	const journal = ledger(db, root);
	const calls: number[] = [];
	const first = journal.replayable("batch", (name, n) => {
		calls.push(n);
		if (n === 2) throw new Error("transient");
		return observed(name, n);
	});
	first("cartons", 1);
	assert.throws(() => first("cartons", 2), /transient/);
	assert.throws(() => first("cartons", 3), /already failed/);
	const next = journal.replayable("batch", (name, n) => {
		calls.push(n);
		return observed(name, n);
	});
	for (const n of [1, 2, 3]) next("cartons", n);
	assert.deepEqual(calls, [1, 2, 2, 3]);
	assert.equal(journal.counts().calls, 3);
	assert.throws(
		() => journal.replayable("batch", observed)("cartons", 7),
		/Non-deterministic/,
	);
	db.exec("DELETE FROM calls WHERE ordinal=1");
	assert.throws(() => journal.replayable("batch", observed), /Non-contiguous/);
});

// One controlled fault on the first function. A partial comparison containing
// this discrepancy must not start shrinking until comparison is complete.
function observed(name: string, n: number) {
	const expected = benchmarks.find((c) => c.name === name)?.reference?.(n);
	if (typeof expected !== "number") throw new Error("No reference");
	return {
		kind: "value" as const,
		value: expected + Number(name === "cartons" && n === 99999),
	};
}

test("Omega retry preserves the exact sequence at comparison, minimization and verification boundaries", {
	timeout: 120000,
}, async (t) => {
	const settings = fixture(t);
	const baseline: string[] = [];
	const clean = await hunt(settings, (name, n) => {
		baseline.push(`${name}:${n}`);
		return observed(name, n);
	});
	const first = clean.batches[0];
	assert.ok(first);
	const shrink = first.batch.inputs.length;
	const verification =
		baseline.findIndex((name) => name.startsWith("cartons_faulty:")) - 1;
	assert.ok(verification > shrink);
	assert.equal(baseline[verification], "cartons:99999");
	for (const [runId, failAt] of [
		["first", 0],
		["mid", 4],
		["shrink", shrink + 1],
		["verification", verification],
	] as const) {
		await t.test(runId, async () => {
			const successful: string[] = [];
			let attempts = 0;
			const report = await hunt({ ...settings, runId }, (name, n) => {
				if (attempts++ === failAt)
					throw new Error("transient infrastructure failure");
				successful.push(`${name}:${n}`);
				return observed(name, n);
			});
			assert.deepEqual(successful, baseline);
			assert.equal(attempts, baseline.length + 1);
			assert.equal(report.summary.calls, baseline.length);
			assert.equal(report.summary.confirmed, 1);
			assert.deepEqual(report.counterexamples, clean.counterexamples);
			assert.deepEqual(
				report.batches.map((b) => b.investigation.findings),
				clean.batches.map((b) => b.investigation.findings),
			);
			assert.equal(report.events.filter((e) => e.event === "retry").length, 1);
			assert.equal(
				report.events.filter((e) => e.event === "completed").length,
				13,
			);
		});
	}
});

test("persistent failure leaves only a contiguous committed prefix, recoverable by a new invocation", async (t) => {
	const settings = fixture(t);
	const calls: number[] = [];
	await assert.rejects(
		hunt(settings, (name, n) => {
			calls.push(n);
			if (n === 99999) throw new Error("unavailable");
			return observed(name, n);
		}),
	);
	const dir = join(settings.root, "simulation", settings.runId);
	const report = JSON.parse(readFileSync(join(dir, "morning.json"), "utf8"));
	assert.equal(report.complete, false);
	assert.equal(report.summary.confirmed, 0);
	assert.deepEqual(report.regressions, []);
	assert.deepEqual(calls, [0, 1, 99999, 99999]);
	const db = new DatabaseSync(join(dir, "state.sqlite"), { readOnly: true });
	try {
		assert.deepEqual(
			db
				.prepare("SELECT ordinal FROM calls ORDER BY ordinal")
				.all()
				.map((r) => r.ordinal),
			[0, 1],
		);
		assert.equal(
			db
				.prepare(
					"SELECT count(*) AS n FROM tasks WHERE id LIKE 'investigator:%'",
				)
				.get()?.n,
			0,
		);
	} finally {
		db.close();
	}
	const retry: number[] = [];
	const result = await hunt(settings, (name, n) => {
		retry.push(n);
		return observed(name, n);
	});
	assert.equal(retry[0], 99999);
	assert.equal(result.summary.calls, retry.length + 2);
	assert.equal(result.summary.confirmed, 1);
	assert.equal(result.recoveries.at(-1)?.recovery, "manual-or-unknown");
});

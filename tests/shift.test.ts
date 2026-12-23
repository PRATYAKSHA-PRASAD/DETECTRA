import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { generate } from "../src/batches.ts";
import { benchmarks } from "../src/contracts.ts";
import type { Event } from "../src/ledger.ts";
import { python } from "../src/python.ts";
import { hunt } from "../src/schedule.ts";
import { supervise } from "../src/shift.ts";
import { automatic, continuous, type Worker } from "../src/supervision.ts";
import { verify } from "../src/verify.ts";

test("only a consecutive worker launched by the original supervisor qualifies as automatic", () => {
	const first: Worker = {
		session: randomUUID(),
		generation: 0,
		parent: 123,
		pid: 124,
	};
	const second: Worker = {
		...first,
		generation: 1,
		pid: 125,
		previous: { pid: 124, signal: "SIGKILL", status: null },
	};
	const start: Event = {
		event: "started",
		task: "hunt",
		summary: "test",
		activeMs: 0,
		timestamp: new Date().toISOString(),
		worker: first,
	};
	const recovered: Event = {
		...start,
		event: "recovered",
		worker: second,
		recovery: "automatic",
	};
	assert.ok(automatic(first, second));
	assert.ok(continuous([start, recovered]));
	assert.ok(
		!continuous([start, { ...recovered, recovery: "manual-or-unknown" }]),
	);
	assert.ok(!continuous([start, recovered, recovered]));
	for (const changed of [
		{ parent: 444 },
		{ session: randomUUID() },
		{ generation: 2 },
		{ previous: { pid: 123, signal: "SIGKILL" as const, status: null } },
		{ previous: { pid: 124, signal: "SIGTERM" as const, status: null } },
	]) {
		assert.ok(
			!continuous([start, { ...recovered, worker: { ...second, ...changed } }]),
		);
	}
	assert.ok(!continuous([start, { ...recovered, timestamp: "not a time" }]));
	assert.ok(!automatic(undefined, second));
});

test("the overnight seed has capacity for 1000 rounds without repeating primary inputs", () => {
	let total = 0;
	for (const [index, contract] of benchmarks.entries()) {
		const seen = new Set<number>();
		for (let round = 0; round < 1000; round++) {
			const seed = (20261222 + Math.imul(round, 0x9e3779b1) + index) >>> 0;
			const batch = generate(contract, seed, round, seen, [], 16);
			assert.ok(batch.inputs.length >= 16);
			for (const n of batch.inputs) {
				assert.ok(!seen.has(n));
				seen.add(n);
			}
		}
		total += seen.size;
	}
	assert.ok(total >= 96000);
});

test("Python adapter identifies, extracts and validates the wire format", () => {
	assert.ok(python.identifies("sample.py"));
	assert.ok(!python.identifies("sample.cpp"));
	const targets = python.extract(
		python.snapshot("examples/night_depot_bench").input,
	);
	assert.deepEqual(
		targets.map((target) => target.id.split(":").at(-1)),
		benchmarks.map((c) => c.name),
	);
	assert.deepEqual(JSON.parse(python.serialize("source", "checkout", 4)), {
		source: "source",
		name: "checkout",
		input: 4,
	});
	assert.throws(() => python.serialize("source", "bad()", 4));
	assert.deepEqual(
		python.parse('{"kind":"exception","name":"ValueError"}'),
		python.classifyException("ValueError"),
	);
});

test("watchdog retries crashes at most twice, respects termination and exhaustion", () => {
	let retries = 0;
	const notify = () => {
		retries++;
	};
	assert.equal(
		supervise(
			() => ({
				status: retries ? 0 : null,
				signal: retries ? null : "SIGKILL",
			}),
			notify,
		),
		0,
	);
	assert.equal(retries, 1);
	assert.equal(
		supervise(() => ({ status: 1, signal: null }), notify),
		1,
	);
	assert.equal(retries, 3);
	assert.equal(
		supervise(() => ({ status: 2, signal: null }), notify),
		2,
	);
	assert.equal(
		supervise(() => ({ status: null, signal: "SIGINT" }), notify),
		1,
	);
	assert.equal(retries, 3);
});

test("active budget stops at a full round; no sleeps, restart does not extend a finished run", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "detectra-budget-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const settings = {
		root,
		runId: "short",
		durationMs: 1,
		rounds: 3,
		seed: 4,
		size: 1,
	};
	const result = await hunt(settings, () => ({ kind: "timeout" }));
	assert.equal(result.durationReached, true);
	assert.equal(result.summary.completedBatches, 6);
	assert.equal(result.summary.executed, result.summary.timeouts);
	assert.equal(result.summary.confirmed, 0);
	assert.deepEqual(await hunt(settings, () => assert.fail()), result);
	assert.throws(
		() => verify(join(root, "simulation", "short"), "short", false),
		/Simulations/,
	);
	await assert.rejects(
		hunt({ ...settings, durationMs: -1 }, () => assert.fail()),
	);
	await assert.rejects(
		hunt({ ...settings, localModel: "remote-cloud" }, () => assert.fail()),
	);
});

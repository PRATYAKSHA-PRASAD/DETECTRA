import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { benchmarks } from "../src/contracts.ts";
import type { Execute } from "../src/docker.ts";
import { hunt } from "../src/schedule.ts";
import { verify } from "../src/verify.ts";

function setup(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "detectra-hunt-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return { root, runId: "resume", seed: 35, rounds: 2, size: 2 };
}

// Simulated mismatches are intentionally unrelated to the benchmark bugs.
const simulation: Execute = (name, n) => {
	const truth = benchmarks.find((c) => c.name === name)?.reference?.(n);
	if (typeof truth !== "number") throw new Error("Unknown reference");
	return {
		kind: "value",
		value: name === "checkout_faulty" && n === 4999 ? 0 : truth,
	};
};

test("SIGKILL mid-batch reuses committed agents and calls; projections are idempotent", {
	timeout: 120000,
}, async (t) => {
	const options = setup(t);
	const child = fork(new URL("./hunt-worker.ts", import.meta.url), [
		options.root,
	]);
	t.after(() => {
		if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
	});
	assert.deepEqual(await once(child, "exit"), [null, "SIGKILL"]);
	const calls: string[] = [];
	const result = await hunt(options, (name, n) => {
		calls.push(`${name}:${n}`);
		return simulation(name, n);
	});
	assert.equal(calls[0], "cartons_faulty:1");
	assert.equal(result.mode, "simulation");
	assert.equal(result.summary.completedBatches, 12);
	assert.equal(result.summary.confirmed, 1);
	assert.equal(result.summary.falsePositives, 0);
	assert.equal(result.planner.length, 4);
	assert.equal(result.agentHistory.length, 24);
	assert.ok(result.summary.runtimeMs > 0);
	assert.equal(result.recoveries.length, 1);
	const ids = result.events
		.filter((e) => e.event === "completed")
		.map((e) => e.task);
	assert.equal(new Set(ids).size, 25);
	assert.equal(ids.length, 25);
	const cases = result.batches.flatMap((row) =>
		row.batch.inputs.map((n) => `${row.batch.name}:${n}`),
	);
	assert.equal(new Set(cases).size, cases.length);
	const dir = join(options.root, "simulation", "resume");
	const regression = result.regressions[0];
	assert.ok(regression);
	const file = join(dir, regression);
	const testSource = readFileSync(file, "utf8");
	assert.match(testSource, /self.assertEqual\(checkout_faulty\(4999\), 4999\)/);
	const parsed = spawnSync(
		"python3",
		["-I", "-S", "-c", "import ast,sys\nast.parse(sys.stdin.read())"],
		{ input: testSource },
	);
	assert.equal(parsed.status, 0);
	assert.match(readFileSync(join(dir, "morning.md"), "utf8"), /SIMULATION/);
	rmSync(file);
	const replay = await hunt(options, () =>
		assert.fail("No calls after completion"),
	);
	assert.deepEqual(replay, result);
	assert.equal(readFileSync(file, "utf8"), testSource);
	await assert.rejects(
		hunt({ ...options, seed: 36 }, simulation),
		/input changed/,
	);
});

test("infrastructure errors do not create false evidence; failed task can resume", async (t) => {
	const options = { ...setup(t), rounds: 1 };
	await assert.rejects(
		hunt(options, () => {
			throw new Error("unavailable");
		}),
	);
	const partial = JSON.parse(
		readFileSync(
			join(options.root, "simulation", "resume", "morning.json"),
			"utf8",
		),
	);
	assert.equal(partial.complete, false);
	assert.equal(partial.summary.confirmed, 0);
	assert.equal(partial.summary.executed, 0);
	assert.ok(
		partial.recoveries.some((e: { event: string }) => e.event === "retry"),
	);
	const resumed = await hunt(options, simulation);
	assert.equal(resumed.complete, true);
	assert.equal(resumed.summary.completedBatches, 6);
	for (const invalid of [
		{ rounds: 0 },
		{ size: 33 },
		{ seed: -1 },
		{ runId: ".." },
	])
		await assert.rejects(
			hunt({ ...options, ...invalid }, simulation),
			/Invalid hunt settings/,
		);
});

test("Docker integration: evaluate all labelled pairs with real executions", {
	skip: process.env.DETECTRA_DOCKER_TEST !== "1",
	timeout: 600000,
}, async (t) => {
	const options = setup(t);
	const result = await hunt({ ...options, rounds: 1, size: 1 });
	const dir = join(options.root, "docker", options.runId);
	assert.equal(
		verify(dir, options.runId, false).uniqueInputs,
		result.summary.executed,
	);
	assert.throws(() => verify(dir, options.runId, true), /six hours/);
	assert.equal(result.mode, "docker");
	assert.equal(result.summary.detections, 3);
	assert.equal(result.summary.falsePositives, 0);
	assert.equal(result.summary.inconclusive + result.summary.timeouts, 0);
	assert.ok(result.functions.every((f) => f.tested > 0));
});

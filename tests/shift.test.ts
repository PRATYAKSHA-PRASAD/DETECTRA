import assert from "node:assert/strict";
import childProcess, { type SpawnSyncOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { generate } from "../src/batches.ts";
import { benchmarks } from "../src/contracts.ts";
import { huntOptions } from "../src/hunt-options.ts";
import type { Event } from "../src/ledger.ts";
import { python } from "../src/python.ts";
import { hunt } from "../src/schedule.ts";
import { shift, supervise } from "../src/shift.ts";
import {
	automatic,
	continuous,
	type Worker,
	workerRequest,
} from "../src/supervision.ts";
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

test("direct and supervised hunts normalize decimals and reject malformed or ambiguous options", () => {
	const base = ["--id", "demo-1", "--minutes", "000720"];
	for (const mode of ["hunt", "shift"] as const) {
		const parse = (...args: string[]) => huntOptions([...base, ...args], mode);
		assert.equal(parse("--seed", "00000")?.seed, 0);
		assert.equal(parse("--seed=4294967295")?.seed, 0xffffffff);
		assert.equal(parse()?.durationMs, 43200000);
		for (const bad of [
			"",
			"-1",
			"+1",
			"1.0",
			"1e2",
			"0x10",
			" 1",
			"1\n",
			"4294967296",
			"0".repeat(200),
			"--local",
			"1;echo",
			"1 --size 32",
		]) {
			assert.throws(() => parse(`--seed=${bad}`));
		}
		for (const bad of ["0", "721", "1.5", "1e1", "1\n", "--help"]) {
			assert.throws(() =>
				huntOptions(["--id", "ok", `--minutes=${bad}`], mode),
			);
		}
		assert.throws(() => parse("--seed=1", "--seed=2"));
		assert.throws(() => parse("--supervised"));
		assert.throws(() => parse("--id=other"));
	}
	assert.throws(() => huntOptions(["--minutes=1"], "shift"));
	assert.throws(() => huntOptions(["--id=ok"], "shift"));
	assert.throws(() => huntOptions([...base, "--size=1"], "shift"));
	assert.throws(() => huntOptions(["--rounds=1001"], "hunt"));
	assert.throws(() => huntOptions(["--size=0"], "hunt"));
	assert.equal(huntOptions(["--size=32", "--rounds=1000"], "hunt")?.size, 32);
});

test("supervisor never spawns for invalid input; only fixed arguments reach Node", (t) => {
	let payload = "";
	const spawn = t.mock.method(
		childProcess,
		"spawnSync",
		(file: string, args: string[], options: SpawnSyncOptions) => {
			assert.equal(file, process.execPath);
			assert.deepEqual(args, [resolve("src/hunt.ts"), "--supervised"]);
			assert.equal(options.shell, false);
			assert.equal(options.env?.NODE_OPTIONS, undefined);
			assert.equal(options.env?.NODE_PATH, undefined);
			assert.equal(typeof options.input, "string");
			payload = String(options.input);
			return { pid: 123, status: 0, signal: null };
		},
	);
	syncBuiltinESMExports();
	t.after(() => {
		spawn.mock.restore();
		syncBuiltinESMExports();
	});
	const args = ["--id", "new-run", "--minutes=01"];
	assert.throws(() => shift([...args, "--seed=--local"]));
	assert.throws(() => shift(["--id=../escape", "--minutes=1"]));
	assert.equal(spawn.mock.callCount(), 0);
	assert.equal(shift([...args, "--seed=00042"]), 0);
	assert.equal(spawn.mock.callCount(), 1);
	const launch = JSON.parse(payload);
	assert.equal(launch.parent, process.pid);
	assert.equal(launch.generation, 0);
	const { settings, worker } = workerRequest(
		JSON.stringify({ ...launch, parent: process.ppid }),
	);
	assert.equal(worker.pid, process.pid);
	assert.deepEqual(settings, {
		root: "runs",
		runId: "new-run",
		seed: 42,
		rounds: 1000,
		size: 16,
		durationMs: 60000,
	});
	assert.equal(
		JSON.stringify(settings),
		JSON.stringify(
			huntOptions([...args, "--rounds=1000", "--size=16"], "hunt"),
		),
	);
});

test("worker independently rejects malformed settings and restart metadata", () => {
	const settings = huntOptions(["--id=x", "--minutes=1"], "shift");
	const launch = {
		settings,
		session: randomUUID(),
		generation: 0,
		parent: process.ppid,
	};
	const parse = (fields: object) =>
		workerRequest(JSON.stringify({ ...launch, ...fields }));
	for (const change of [
		{ root: "/tmp" },
		{ seed: "42" },
		{ seed: -1 },
		{ runId: "../escape" },
		{ durationMs: 1 },
		{ durationMs: 43260000 },
		{ rounds: 999 },
		{ size: 1 },
		{ localModel: ["model"] },
	]) {
		assert.throws(() => parse({ settings: { ...settings, ...change } }));
	}
	const previous = { pid: process.pid + 1, signal: "SIGKILL", status: null };
	for (const change of [
		{ session: "bad" },
		{ parent: 0 },
		{ generation: 1 },
		{ previous },
		{ generation: 1, previous: { ...previous, signal: "SIGTERM" } },
	]) {
		assert.throws(() => parse(change));
	}
	assert.deepEqual(
		parse({ generation: 1, previous }).worker.previous,
		previous,
	);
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

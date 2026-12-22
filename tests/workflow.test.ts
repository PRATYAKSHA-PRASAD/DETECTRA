import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { provider } from "../src/agents.ts";
import { run } from "../src/workflow.ts";

function setup(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "detectra-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return { repo: "examples/night_depot", runId: "recovery", root };
}

function logs(dir: string) {
	return readFileSync(join(dir, "events.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
}

test("SIGKILL in Architect preserves Scout and retries only unfinished work", {
	timeout: 120000,
}, async (t) => {
	const options = setup(t);
	const child = fork(new URL("./crash-worker.ts", import.meta.url), [
		options.root,
	]);
	t.after(() => {
		if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
	});
	const exited = once(child, "exit");
	const [signal] = await Promise.race([once(child, "message"), exited]);
	assert.equal(signal, "planning");
	await assert.rejects(run(options), /locked/);
	assert.ok(child.kill("SIGKILL"));
	assert.deepEqual(await exited, [null, "SIGKILL"]);
	const offline = provider();
	const calls: string[] = [];
	const report = await run(options, {
		id: offline.id,
		supports: offline.supports,
		async generate(request) {
			calls.push(request.agent.id);
			return offline.generate(request);
		},
	});
	assert.deepEqual(calls, ["architect"]);
	assert.deepEqual(
		report.targets.map((target) => target.focus),
		["rounding", "periodicity"],
	);
	const path = join(report.dir, "plan.json");
	const original = readFileSync(path, "utf8");
	rmSync(path);
	await run(options);
	assert.equal(readFileSync(path, "utf8"), original);
	const events = logs(report.dir);
	assert.equal(events.at(-1).event, "reused");
	assert.ok(events.every((e) => Number.isFinite(Date.parse(e.timestamp))));
	const started = events.filter((e) => e.event === "task.started");
	assert.deepEqual(
		started.map((e) => e.node),
		["input", "discover", "scout", "architect", "architect", "plan"],
	);
	const done = events.filter((e) => e.event === "task.completed");
	assert.equal(new Set(done.map((e) => e.taskId)).size, 5);
	assert.equal(done.length, 5);
	assert.equal(events.filter((e) => e.event === "resumed").length, 1);
});

test("bad model output cannot commit planning or leak raw replies into logs", async (t) => {
	const options = setup(t);
	const offline = provider();
	await assert.rejects(
		run(options, {
			id: offline.id,
			supports: offline.supports,
			async generate(request) {
				return request.agent.id === "scout"
					? offline.generate(request)
					: { content: "private-invalid-reply" };
			},
		}),
	);
	const report = await run(options);
	const events = logs(report.dir);
	assert.equal(
		events.filter((e) => e.node === "scout" && e.event === "task.started")
			.length,
		1,
	);
	assert.ok(events.some((e) => e.event === "failed"));
	assert.ok(!JSON.stringify(events).includes("private-invalid-reply"));
});

test("cannot traverse, or silently reuse a plan against changed files", async (t) => {
	const options = setup(t);
	await assert.rejects(
		run({ ...options, runId: "../other" }),
		/Invalid run ID/,
	);
	await run(options);
	writeFileSync(join(options.root, "changed.py"), "# changed");
	await assert.rejects(
		run({ ...options, repo: options.root }),
		/input changed/,
	);
});

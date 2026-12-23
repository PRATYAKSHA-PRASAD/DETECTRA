import assert from "node:assert/strict";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Event } from "./ledger.ts";
import { readRegular, runDirectory, runId } from "./paths.ts";
import type { report } from "./report.ts";
import { continuous } from "./supervision.ts";

export function verify(dir: string, id: string, overnight: boolean) {
	runId(id);
	const read = (name: string) => readRegular(join(dir, name));
	const data: ReturnType<typeof report> = JSON.parse(read("morning.json"));
	assert.equal(data.runId, id);
	assert.equal(data.mode, "docker", "Simulations do not qualify");
	assert.ok(data.complete, "Incomplete run");
	assert.notEqual(data.durationReached, false, "Requested time not reached");
	const events: Event[] = read("events.jsonl")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	assert.deepEqual(events, data.events, "Log and report disagree");
	assert.equal(events.at(-1)?.event, "finished");
	const done = events.filter((e) => e.event === "completed").map((e) => e.task);
	const unique = new Set(done);
	assert.equal(unique.size, done.length, "Duplicate committed task");
	assert.ok(unique.has("planning"));
	assert.equal(unique.size, 1 + 2 * data.batches.length);
	const cases = new Set<string>();
	for (const { batch, investigation } of data.batches) {
		const key = `${batch.round}:${batch.name}`;
		assert.ok(
			unique.has(`investigator:${key}`) && unique.has(`challenger:${key}`),
		);
		assert.deepEqual(
			batch.inputs,
			investigation.findings.map((f) => f.observation.input),
		);
		for (const input of batch.inputs) {
			const token = `${batch.name}:${input}`;
			assert.ok(!cases.has(token), "Repeated scheduled input");
			cases.add(token);
		}
	}
	assert.ok(cases.size > 0);
	assert.equal(cases.size, data.summary.executed);
	assert.ok(data.summary.calls >= cases.size);
	for (const file of data.regressions) {
		assert.match(file, /^regressions\/test_[a-z0-9_-]+\.py$/);
		assert.ok(read(file).length > 0);
	}
	const activeMs = events.reduce((sum, e) => sum + e.activeMs, 0);
	assert.equal(activeMs, data.summary.runtimeMs);
	const wallMs =
		Date.parse(events.at(-1)?.timestamp ?? "") -
		Date.parse(events[0]?.timestamp ?? "");
	if (overnight) {
		assert.ok(
			activeMs >= 21600000 && wallMs >= 21600000,
			"Less than six hours recorded",
		);
		assert.ok(
			continuous(events),
			"Manual or unattributed restart, or inconsistent timing: review evidence separately",
		);
	}
	return {
		activeMs,
		wallMs,
		uniqueInputs: cases.size,
		completedTasks: unique.size,
		summary: data.summary,
	};
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: { id: { type: "string" }, overnight: { type: "boolean" } },
	});
	const id = runId(values.id);
	console.log(
		verify(runDirectory("runs", "docker", id), id, !!values.overnight),
	);
}

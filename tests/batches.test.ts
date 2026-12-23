import assert from "node:assert/strict";
import { test } from "node:test";
import { challenge, generate, investigate } from "../src/batches.ts";
import { type Contract, observe } from "../src/contracts.ts";
import type { Execute } from "../src/docker.ts";
import { reduce, regression } from "../src/reduce.ts";

const contract: Contract = {
	name: "test_price",
	min: 0,
	max: 100,
	edges: [7, 8],
	examples: new Map([[0, 0]]),
	faulty: true,
	reference: (n) => n,
};
const faulty: Execute = (_, n) => ({
	kind: "value",
	value: n >= 20 ? n + 1 : n,
});

test("rounds are replayable, unique, bounded, include edges, and stop on exhaustion", () => {
	const first = generate(contract, 123, 0, new Set(), [7, 8, -1, 200, 9], 8);
	const seen = new Set(first.inputs);
	assert.deepEqual(
		first,
		generate(contract, 123, 0, new Set(), [7, 8, -1, 200, 9], 8),
	);
	assert.notDeepEqual(
		first.inputs,
		generate(contract, 42, 0, new Set(), [9], 8).inputs,
	);
	assert.ok([0, 1, 7, 8, 9, 99, 100].every((n) => seen.has(n)));
	assert.equal(seen.size, first.inputs.length);
	for (const n of generate(contract, 124, 1, seen, [], 200).inputs) {
		assert.ok(!seen.has(n));
		seen.add(n);
	}
	assert.equal(seen.size, 101);
	assert.deepEqual(generate(contract, 125, 2, seen, [], 5).inputs, []);
});

test("invalid, unknown, conflicting, timeout, value and exception classifications", () => {
	const noRef: Contract = { ...contract, reference: () => null };
	assert.equal(observe(contract, -1, () => assert.fail()).verdict, "invalid");
	assert.equal(observe(noRef, 2, faulty).verdict, "inconclusive");
	assert.equal(observe(noRef, 0, faulty).verdict, "correct");
	assert.equal(
		observe({ ...contract, reference: () => 3 }, 0, faulty).oracle,
		"conflict",
	);
	assert.equal(
		observe(
			{
				...contract,
				reference: () => {
					throw Error();
				},
			},
			1,
			faulty,
		).verdict,
		"inconclusive",
	);
	assert.equal(
		observe(contract, 1, () => ({ kind: "timeout" })).verdict,
		"timeout",
	);
	assert.equal(
		observe(contract, 1, () => ({ kind: "unsupported" })).verdict,
		"inconclusive",
	);
	const raised: Execute = () => ({ kind: "exception", name: "ValueError" });
	assert.equal(observe(contract, 1, raised).verdict, "exception");
	assert.equal(
		observe({ ...contract, reference: () => "ValueError" }, 1, raised).verdict,
		"correct",
	);
	assert.equal(observe(contract, 23, faulty).verdict, "mismatch");
});

test("integer ddmin records attempts and requires a fresh reproduction", () => {
	const original = observe(contract, 95, faulty);
	const result = reduce(contract, original, faulty);
	assert.ok(result.verified && result.reduced.input < 95);
	assert.ok(result.steps.every((step) => step.input >= 0 && step.input <= 100));
	assert.match(regression(contract.name, result), /self.assertEqual/);
	const flaky = reduce(contract, original, (_, n) => ({
		kind: "value",
		value: n,
	}));
	assert.equal(flaky.verified, false);
	assert.throws(() => regression(contract.name, flaky));
});

test("Omega Challenger hands off to Investigator; only discrepancies trigger shrinking", async () => {
	const generated = await challenge(contract, 10, 0, new Set(), [20], 3);
	assert.deepEqual(generated.history.tools, ["generate_batch"]);
	const checked = await investigate(contract, generated.batch, faulty);
	assert.deepEqual(checked.history.tools, ["compare_batch", "shrink_failures"]);
	assert.ok(checked.findings.some((item) => item.reduction?.verified));
	const good = await investigate(contract, generated.batch, (_, n) => ({
		kind: "value",
		value: n,
	}));
	assert.deepEqual(good.history.tools, ["compare_batch"]);
});

import {
	type Contract,
	failure,
	type Observation,
	observe,
	valid,
} from "./contracts.ts";
import type { Execute } from "./language.ts";

function sameFailure(a: Observation, b: Observation) {
	if (!failure(a) || a.verdict !== b.verdict) return false;
	if (a.actual?.kind === "exception")
		return b.actual?.kind === "exception" && a.actual.name === b.actual.name;
	return a.expected === "ValueError"
		? b.expected === "ValueError"
		: typeof b.expected === "number";
}

export type Reduction = {
	original: Observation;
	reduced: Observation;
	steps: Observation[];
	verification: Observation;
	verified: boolean;
};

// ddmin over set bits of distance from the valid point nearest zero. Removing
// chunks preserves sign and the inclusive interval. Also try boundary neighbors.
export function reduce(
	c: Contract,
	original: Observation,
	execute: Execute,
): Reduction {
	if (!failure(original) || !valid(c, original.input))
		throw new Error("Not a reducible failure");
	const base = Math.min(c.max, Math.max(c.min, 0));
	const sign = Math.sign(original.input - base);
	const steps: Observation[] = [];
	const seen = new Set([original.input]);
	let best = original;
	function attempt(n: number) {
		if (
			!valid(c, n) ||
			seen.has(n) ||
			Math.abs(n - base) >= Math.abs(best.input - base)
		)
			return false;
		seen.add(n);
		const observation = observe(c, n, execute);
		steps.push(observation);
		if (!sameFailure(original, observation)) return false;
		best = observation;
		return true;
	}
	for (const edge of [base, ...c.edges].sort(
		(a, b) => Math.abs(a - base) - Math.abs(b - base),
	)) {
		if (attempt(edge)) break;
	}
	const bits = Array.from({ length: 53 }, (_, index) => 2 ** index)
		.filter((bit) => Math.floor(Math.abs(best.input - base) / bit) % 2 === 1)
		.reverse();
	let partitions = 2;
	while (bits.length && steps.length < 64) {
		const width = Math.ceil(bits.length / partitions);
		let changed = false;
		for (let i = 0; i < bits.length && steps.length < 64; i += width) {
			const chunk = bits.slice(i, i + width).reduce((sum, bit) => sum + bit, 0);
			if (attempt(best.input - sign * chunk)) {
				bits.splice(i, width);
				partitions = Math.max(2, partitions - 1);
				changed = true;
				break;
			}
		}
		if (!changed && partitions >= bits.length) break;
		if (!changed) partitions = Math.min(bits.length, 2 * partitions);
	}
	if (steps.length < 64) attempt(best.input - sign);
	const verification = observe(c, best.input, execute);
	const verified =
		sameFailure(best, verification) &&
		best.expected === verification.expected &&
		JSON.stringify(best.actual) === JSON.stringify(verification.actual);
	return { original, reduced: best, steps, verification, verified };
}

export { regression } from "./python.ts";

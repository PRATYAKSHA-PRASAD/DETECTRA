import type { Actual, Execute } from "./language.ts";

export type Expected = number | "ValueError";
export type Contract = {
	name: string;
	min: number;
	max: number;
	edges: number[];
	faulty: boolean;
	reference?: (input: number) => Expected | null;
	examples: Map<number, Expected>;
};
export type Verdict =
	"correct" | "mismatch" | "exception" | "timeout" | "invalid" | "inconclusive";
export type Observation = {
	input: number;
	expected: Expected | null;
	actual: Actual | null;
	verdict: Verdict;
	oracle: "reference" | "documented" | "both" | "none" | "conflict";
};

export function valid(c: Contract, n: number) {
	return Number.isSafeInteger(n) && n >= c.min && n <= c.max;
}

function oracle(
	c: Contract,
	n: number,
): Pick<Observation, "expected" | "oracle"> {
	const documented = c.examples.get(n);
	let reference: Expected | null = null;
	try {
		reference = c.reference?.(n) ?? null;
	} catch {
		return { expected: null, oracle: "none" };
	}
	if (
		reference !== null &&
		reference !== "ValueError" &&
		!Number.isSafeInteger(reference)
	)
		return { expected: null, oracle: "none" };
	if (
		documented !== undefined &&
		reference !== null &&
		reference !== documented
	)
		return { expected: null, oracle: "conflict" };
	if (documented !== undefined)
		return {
			expected: documented,
			oracle: reference === null ? "documented" : "both",
		};
	return {
		expected: reference,
		oracle: reference === null ? "none" : "reference",
	};
}

function compare(expected: Expected | null, actual: Actual): Verdict {
	if (expected === null || actual.kind === "unsupported") return "inconclusive";
	if (actual.kind === "timeout") return "timeout";
	if (actual.kind === "exception")
		return expected === actual.name ? "correct" : "exception";
	return actual.value === expected ? "correct" : "mismatch";
}

export function observe(
	c: Contract,
	input: number,
	execute: Execute,
): Observation {
	if (!valid(c, input))
		return {
			input,
			actual: null,
			expected: null,
			verdict: "invalid",
			oracle: "none",
		};
	const truth = oracle(c, input);
	const actual = execute(c.name, input);
	return { input, ...truth, actual, verdict: compare(truth.expected, actual) };
}

export function failure(o: Observation) {
	return o.verdict === "mismatch" || o.verdict === "exception";
}

// The independently authored references run in TypeScript, never in the target process.
const standard = { min: 0, max: 100000, examples: new Map<number, Expected>() };
const carton = {
	...standard,
	edges: [11, 12, 13, 23, 24, 25],
	reference: (n: number) => Math.ceil(n / 12),
};
const postage = {
	...standard,
	edges: [499, 500, 501, 999, 1000, 1001],
	reference: (n: number) =>
		n <= 500 ? 350 : 350 + 75 * Math.ceil((n - 500) / 500),
};
const discount = {
	...standard,
	edges: [4999, 5000, 5001],
	reference: (n: number) => (n < 5000 ? n : n - Math.floor(n / 10)),
};
export const benchmarks: Contract[] = [
	{ ...carton, name: "cartons", faulty: false },
	{ ...carton, name: "cartons_faulty", faulty: true },
	{ ...postage, name: "postage", faulty: false },
	{ ...postage, name: "postage_faulty", faulty: true },
	{ ...discount, name: "checkout", faulty: false },
	{ ...discount, name: "checkout_faulty", faulty: true },
];

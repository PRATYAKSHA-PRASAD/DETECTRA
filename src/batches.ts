import { functionModel } from "@future-agi/omega-core/testing";
import { agent, runAgent, tool } from "@future-agi/omega-sdk";
import {
	type Contract,
	failure,
	type Observation,
	observe,
	valid,
} from "./contracts.ts";
import type { Execute } from "./language.ts";
import { type Reduction, reduce } from "./reduce.ts";

export type Batch = {
	name: string;
	round: number;
	seed: number;
	inputs: number[];
};
export type Finding = { observation: Observation; reduction?: Reduction };

// The seeded traversal is a permutation of the inclusive range. Filtering
// previously scheduled probes cannot cause an infinite rejection loop.
export function generate(
	c: Contract,
	seed: number,
	round: number,
	prior: ReadonlySet<number>,
	planned: number[],
	size: number,
): Batch {
	const population = c.max - c.min + 1;
	if (
		!Number.isSafeInteger(population) ||
		population < 1 ||
		population > 1000000
	)
		throw new Error("Unsupported input domain");
	const inputs = new Set<number>();
	const add = (n: number) => {
		if (valid(c, n) && !prior.has(n)) inputs.add(n);
	};
	if (round === 0) {
		for (const n of [
			c.min,
			c.min + 1,
			c.max - 1,
			c.max,
			0,
			...c.edges,
			...c.examples.keys(),
			...planned,
		])
			add(n);
	}
	const goal = inputs.size + size;
	let state = seed;
	const next = () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state;
	};
	let cursor = next() % population;
	let stride = next() % population || 1;
	function gcd(a: number, b: number): number {
		return b === 0 ? a : gcd(b, a % b);
	}
	while (gcd(stride, population) !== 1) stride++;
	for (let i = 0; i < population && inputs.size < goal; i++) {
		add(c.min + cursor);
		cursor = (cursor + stride) % population;
	}
	return { name: c.name, round, seed, inputs: [...inputs] };
}

// Omega drives tool calls. Its deterministic, keyless policy decides whether
// another tool is warranted; the actual evidence always comes from tools.
async function operate(
	id: "challenger" | "investigator",
	input: object,
	actions: Record<string, () => object>,
	next: () => string | undefined,
) {
	// Omega may turn a thrown tool error into a tool result and ask for another
	// turn. Never let that turn consume partially built findings or retry a tool.
	let failed = false;
	const model = functionModel({
		id: `${id}-policy`,
		respond: (_request, { call }) => {
			if (failed) return "Aborted";
			const name = next();
			return name
				? {
						content: "",
						toolCalls: [{ id: `call_${call}`, name, arguments: {} }],
					}
				: "Complete";
		},
	});
	const tools = Object.entries(actions).map(([name, invoke]) =>
		tool({
			name,
			description: name.replaceAll("_", " "),
			inputSchema: {},
			execute: () => {
				if (failed) throw new Error("Attempt already failed");
				try {
					return JSON.stringify(invoke());
				} catch {
					failed = true;
					throw new Error("Tool execution aborted");
				}
			},
		}),
	);
	const worker = agent({
		id,
		name: id,
		model: model.id,
		tools,
		instructions:
			id === "challenger"
				? "Generate a unique constrained test batch using the recorded seed."
				: "Compare the supplied batch with trusted oracles. Reduce and recheck discrepancies only.",
	});
	const result = await runAgent(worker, JSON.stringify(input), {
		providers: [model],
		maxTurns: 3,
	});
	if (
		failed ||
		!result.toolResults.length ||
		result.toolResults.some((row) => !row.ok) ||
		next()
	)
		throw new Error(`${id} tool failed`);
	return {
		agent: id,
		omegaRunId: result.id,
		tools: result.toolResults.map((row) => row.name),
	};
}

export async function challenge(
	c: Contract,
	seed: number,
	round: number,
	prior: Set<number>,
	planned: number[],
	size: number,
) {
	const batches: Batch[] = [];
	const history = await operate(
		"challenger",
		{ name: c.name, round, seed, planned, size },
		{
			generate_batch: () => {
				const batch = generate(c, seed, round, prior, planned, size);
				batches.push(batch);
				return batch;
			},
		},
		() => (batches.length ? undefined : "generate_batch"),
	);
	const batch = batches[0];
	if (!batch?.inputs.length) throw new Error("No remaining inputs");
	return { history, batch };
}

export async function investigate(c: Contract, batch: Batch, execute: Execute) {
	if (c.name !== batch.name || !batch.inputs.length)
		throw new Error("Invalid batch handoff");
	const findings: Finding[] = [];
	const pending = () =>
		findings.filter((item) => failure(item.observation) && !item.reduction);
	const history = await operate(
		"investigator",
		batch,
		{
			compare_batch: () => {
				for (const n of batch.inputs)
					findings.push({ observation: observe(c, n, execute) });
				return { observations: findings.length, suspects: pending().length };
			},
			shrink_failures: () => {
				for (const item of pending())
					item.reduction = reduce(c, item.observation, execute);
				return {
					verified: findings.filter((item) => item.reduction?.verified).length,
				};
			},
		},
		() =>
			!findings.length
				? "compare_batch"
				: pending().length
					? "shrink_failures"
					: undefined,
	);
	if (findings.length !== batch.inputs.length)
		throw new Error("Incomplete batch");
	return { history, findings };
}

import { functionModel } from "@future-agi/omega-core/testing";
import { agent, runAgent, tool } from "@future-agi/omega-sdk";
// As in batches.ts, Omega drives the tool, never the evidence. Seal the
// attempt before invoking it: a failed tool turn must not repeat side effects.
export async function step<T extends object>(
	id: string,
	name: string,
	invoke: () => T | Promise<T>,
	target = "examples/review/benchmark.py",
) {
	let started = false;
	let output: T | undefined;
	const model = functionModel({
		id: `${id}-policy`,
		respond: () =>
			started
				? "Complete"
				: {
						content: "",
						toolCalls: [{ id: "call_1", name, arguments: {} }],
					},
	});
	const action = tool({
		name,
		description: name.replaceAll("_", " "),
		inputSchema: {},
		execute: async () => {
			if (started) throw new Error("Attempt already started");
			started = true;
			output = await invoke();
			return JSON.stringify(output);
		},
	});
	const worker = agent({
		id,
		name: id,
		model: model.id,
		tools: [action],
		instructions: `Run ${name} once.`,
	});
	const result = await runAgent(worker, target, {
		providers: [model],
		maxTurns: 2,
	});
	if (!output || result.toolResults.length !== 1 || !result.toolResults[0]?.ok)
		throw new Error(`${id} failed`);
	return { agent: id, omegaRunId: result.id, ...output };
}

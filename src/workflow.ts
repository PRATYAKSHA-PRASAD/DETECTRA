import { join } from "node:path";
import type {
	AgentWorkflowCheckpoint,
	ModelProvider,
} from "@future-agi/omega-core";
import { crew, provider } from "./agents.ts";
import type { LanguageAdapter } from "./language.ts";
import { fixtureDigest, subscription } from "./oauth.ts";
import { runId as validateId } from "./paths.ts";
import type { Plan } from "./planning.ts";
import { python } from "./python.ts";
import { type Identity, openStore, writeArtifact } from "./store.ts";

export type RunOptions = {
	repo: string;
	runId: string;
	root: string;
	localModel?: string;
	adapter?: LanguageAdapter;
	live?: boolean;
};

function output(checkpoint: AgentWorkflowCheckpoint) {
	const nodes = checkpoint.state.nodes;
	if (
		!nodes ||
		typeof nodes !== "object" ||
		Array.isArray(nodes) ||
		typeof nodes.plan !== "string"
	) {
		throw new Error("Missing saved plan");
	}
	return nodes.plan;
}

function publish(dir: string, identity: Identity, content: unknown) {
	if (typeof content !== "string") throw new Error("Missing plan");
	const targets: Plan = JSON.parse(content);
	const cases = targets.flatMap((target) => target.cases);
	const known = cases.filter((item) => item.oracle === "documented").length;
	const summary = `${targets.length} functions, ${cases.length} planned cases (${known} documented, ${cases.length - known} need review). No target code executed.`;
	writeArtifact(
		join(dir, "plan.json"),
		`${JSON.stringify({ ...identity, summary, targets }, null, 2)}\n`,
	);
	return { dir, summary, targets };
}

export async function run(options: RunOptions, model?: ModelProvider) {
	const { repo, root, runId, localModel } = options;
	validateId(runId);
	const adapter = options.adapter ?? python;
	const { digest, input, count } = adapter.snapshot(repo);
	if (
		options.live &&
		(adapter !== python || localModel || model || digest !== fixtureDigest)
	)
		throw new Error("Live mode requires original Night Depot");
	const mode = options.live ? "live" : localModel ? "local" : "offline";
	const selected = options.live
		? subscription()
		: (model ?? provider(localModel));
	const identity: Identity = {
		runId,
		mode,
		digest,
		model: localModel ?? selected.id,
		version: 1,
	};
	const store = await openStore(root, identity);
	const { dir, checkpoint, log } = store;
	try {
		if (checkpoint?.completedNodeIds.includes("plan")) {
			const result = publish(dir, identity, output(checkpoint));
			await log({
				event: "reused",
				summary: `Reused completed plan. ${result.summary}`,
			});
			return result;
		}
		await log(
			checkpoint
				? {
						event: "resumed",
						summary: `Resuming at ${checkpoint.nextNodeIds.join(", ")}`,
					}
				: {
						event: "started",
						summary: `Inspecting ${count} ${adapter.language} files (${mode})`,
					},
		);
		const { runner, workflow } = crew(
			input,
			selected,
			async (event) => {
				const {
					kind,
					nodeId,
					workflowRunId: omegaRunId,
					checkpoint: saved,
				} = event;
				if (kind === "workflow.step.started" && nodeId) {
					await log({
						event: "task.started",
						node: nodeId,
						omegaRunId,
						summary: `Started ${nodeId}`,
					});
				}
				// Failed snapshots must not replace the last successful boundary.
				if (
					kind === "workflow.checkpointed" &&
					saved?.phase === "after_superstep"
				) {
					const node = saved.completedNodeIds.at(-1);
					if (!node) throw new Error("Missing task ID");
					await log(
						{
							event: "task.completed",
							node,
							omegaRunId,
							summary: `Saved ${node}; next: ${saved.nextNodeIds.join(", ") || "done"}`,
						},
						saved,
					);
				}
			},
			adapter,
		);
		const args = { input: { digest } };
		const result = checkpoint
			? await runner.resume(workflow, args, { checkpoint })
			: await runner.run(workflow, args);
		if (result.status !== "succeeded") {
			const failure =
				result.steps.find((step) => step.status === "failed")?.error ?? "";
			const cause =
				/Omega CLI failed: (rate limit|429|expired|401|403|fetch failed|timeout|unsupported|not supported|login|auth|process error|check setup|OAuth login required)/.exec(
					failure,
				);
			const invalid =
				/Agent reply rejected: (not JSON|invalid schema)|Expected one complete, tool-free Omega turn/.exec(
					failure,
				);
			throw new Error(
				cause?.[0] ?? invalid?.[0] ?? "Omega workflow did not succeed",
			);
		}
		const report = publish(dir, identity, result.output);
		await log({ event: "finished", summary: report.summary });
		return report;
	} catch (error) {
		await log({
			event: "failed",
			summary: "Run failed. The last committed checkpoint is retained.",
		});
		throw error;
	} finally {
		store.close();
	}
}

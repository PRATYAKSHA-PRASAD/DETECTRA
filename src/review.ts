import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { functionModel } from "@future-agi/omega-core/testing";
import { agent, runAgent, tool } from "@future-agi/omega-sdk";
import { dockerExecutor } from "./docker.ts";
import { readRegular } from "./paths.ts";
import {
	askTirion,
	candidate,
	propose,
	verifyCandidate,
} from "./review-candidate.ts";
import {
	cleanHead,
	gitReader,
	latestAnalysis,
	snapshotHelp,
	sonarPassed,
} from "./review-gate.ts";

const usage = `node src/review.ts --propose             Ask Tirion once; create ${candidate} exclusively.
node src/review.ts --verify              Check the on-disk candidate in Docker.
node src/review.ts --gate                Reverify and assess committed main for human review only.

${snapshotHelp}`;

// As in batches.ts, Omega drives the tool, never the evidence. Seal the
// attempt before invoking it: a failed tool turn must not repeat side effects.
async function step<T extends object>(
	id: string,
	name: string,
	invoke: () => T | Promise<T>,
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
	const result = await runAgent(worker, candidate, {
		providers: [model],
		maxTurns: 2,
	});
	if (!output || result.toolResults.length !== 1 || !result.toolResults[0]?.ok)
		throw new Error(`${id} failed`);
	return { agent: id, omegaRunId: result.id, ...output };
}

const root = fileURLToPath(new URL("../", import.meta.url));
const local = {
	root,
	ask: askTirion,
	isolate: dockerExecutor,
	git: gitReader(root),
	analysis: () => latestAnalysis(),
};

export async function review(args: string[], io = local) {
	const [mode] = args;
	if (!args.length || (mode === "--help" && args.length === 1))
		return { usage };
	if (mode === "--propose" && args.length === 1) {
		const proposal = await step("proposer", "propose_corrections", () =>
			propose(io.root, io.ask),
		);
		return { proposal };
	}
	const gating = mode === "--gate" && args.length === 1;
	if (!gating && !(mode === "--verify" && args.length === 1))
		throw new Error("Invalid arguments");

	const readCandidate = () => readRegular(join(io.root, candidate), 65536);
	const source = readCandidate();
	const before = gating ? cleanHead(io.git, source) : null;
	const verification = await step("verifier", "verify_boundaries", () =>
		verifyCandidate(source, io.isolate),
	);
	if (!gating) return { verification };

	const gate = await step("gatekeeper", "assess_human_review", async () => {
		const data = await io.analysis();
		const head = cleanHead(io.git, source);
		const clean =
			head !== null && head === before && readCandidate() === source;
		const sonar = head !== null && sonarPassed(data, head);
		const decision =
			clean && verification.passed && sonar ? "HUMAN_REVIEW" : "HOLD";
		return {
			head,
			clean,
			sonar,
			decision,
			analysisId: data.analysisId,
			analyzedRevision: data.revision,
		};
	});
	return { verification, gate };
}

if (import.meta.main) {
	try {
		const result = await review(process.argv.slice(2));
		console.log(result.usage ?? JSON.stringify(result, null, 2));
		if (
			result.verification?.passed === false ||
			result.gate?.decision === "HOLD"
		)
			process.exitCode = 1;
	} catch {
		console.error(
			"HOLD: review unavailable. Check arguments, candidate, Git, SonarCloud connectivity and required tools. See --help.",
		);
		process.exitCode = 1;
	}
}

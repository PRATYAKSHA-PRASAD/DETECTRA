import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerExecutor } from "./docker.ts";
import { step } from "./omega-step.ts";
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

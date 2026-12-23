import { join } from "node:path";
import type { challenge, investigate } from "./batches.ts";
import { benchmarks, failure } from "./contracts.ts";
import type { LanguageAdapter } from "./language.ts";
import type { Event } from "./ledger.ts";
import { directory } from "./paths.ts";
import { writeArtifact } from "./store.ts";

export type Completed = Awaited<ReturnType<typeof challenge>> & {
	investigation: Awaited<ReturnType<typeof investigate>>;
};
export type RunInfo = {
	runId: string;
	seed: number;
	rounds: number;
	size: number;
	digest: string;
	image: string;
	mode: "docker" | "simulation";
	localModel?: string;
	durationMs?: number;
};
export type PlannerEvent = {
	timestamp: string;
	event: string;
	node?: string;
	omegaRunId?: string;
};

export function report(
	dir: string,
	info: RunInfo,
	rows: Completed[],
	events: Event[],
	counts: { calls: number; executionMs: number },
	planner: PlannerEvent[],
	complete: boolean,
	adapter: LanguageAdapter,
) {
	const cases = rows.flatMap(({ batch, investigation }) =>
		investigation.findings.map((item) => ({
			name: batch.name,
			round: batch.round,
			...item,
		})),
	);
	const confirmed = cases.filter((c) => c.reduction?.verified);
	const inconclusive = cases.filter(
		(c) =>
			c.observation.verdict === "inconclusive" ||
			(failure(c.observation) && !c.reduction?.verified),
	);
	const regressions = new Set<string>();
	const counterexamples = [];
	for (const item of confirmed) {
		const reduction = item.reduction;
		if (!reduction) continue;
		const { original, reduced } = reduction;
		const artifact = adapter.regression(item.name, reduction);
		if (!/^test_[a-z0-9_-]+\.py$/.test(artifact.filename))
			throw new Error("Unsafe regression filename");
		const file = `regressions/${artifact.filename}`;
		if (!regressions.has(file)) {
			directory(join(dir, "regressions"), true);
			writeArtifact(join(dir, file), artifact.source);
			regressions.add(file);
		}
		counterexamples.push({
			name: item.name,
			original: original.input,
			reduced: reduced.input,
			category: reduced.verdict,
			expected: reduced.expected,
			actual: reduced.actual,
			file,
		});
	}
	const functions = benchmarks.map((c) => {
		const observations = cases.filter((item) => item.name === c.name);
		const flagged = observations.some((item) => item.reduction?.verified);
		const decisive =
			observations.some((item) => item.observation.verdict === "correct") ||
			flagged;
		return {
			name: c.name,
			faulty: c.faulty,
			tested: observations.length,
			flagged,
			decisive,
		};
	});
	const detections = functions.filter((f) => f.faulty && f.flagged).length;
	const falsePositives = functions.filter((f) => !f.faulty && f.flagged).length;
	const recoveries = events.filter(
		(e) => e.event === "recovered" || e.event === "retry",
	);
	const agentHistory = rows.flatMap((r) => [
		r.history,
		r.investigation.history,
	]);
	const runtimeMs = events.reduce((sum, e) => sum + e.activeMs, 0);
	const summary = {
		completedBatches: rows.length,
		executed: cases.filter((c) => c.observation.actual !== null).length,
		confirmed: confirmed.length,
		correct: cases.filter((c) => c.observation.verdict === "correct").length,
		inconclusive: inconclusive.length,
		invalid: cases.filter((c) => c.observation.verdict === "invalid").length,
		timeouts: cases.filter((c) => c.observation.verdict === "timeout").length,
		exceptions: cases.filter((c) => c.observation.verdict === "exception")
			.length,
		detections,
		falsePositives,
		runtimeMs,
		...counts,
	};
	const limitations = [
		"Bounded unary integers; reduction is not guaranteed globally minimal.",
		"Counts use committed batches. Calls include reduction, verification and unfinished batches. Timeouts are not confirmed defects.",
		"Active time measures recorded monotonic intervals; excludes downtime and any lost interval before a crash. Not evidence of an uninterrupted six-hour run.",
		info.localModel
			? `Local planner requested: ${info.localModel}. Challenger and Investigator use deterministic policies.`
			: "Deterministic Omega policies; no live inference.",
		"Benchmark labels are only for evaluation.",
	];
	const result = {
		...info,
		language: adapter.language,
		complete,
		durationReached: info.durationMs ? runtimeMs >= info.durationMs : null,
		infrastructureFailures: events.filter(
			(e) => e.event === "retry" || e.event === "failed",
		),
		summary,
		functions,
		counterexamples,
		regressions: [...regressions],
		planner,
		agentHistory,
		recoveries,
		events,
		limitations,
		batches: rows,
	};
	const title =
		info.mode === "docker"
			? "Docker benchmark"
			: "SIMULATION — not execution evidence";
	const lines = [
		`# Detectra morning report — ${title}`,
		"",
		`Run ${info.runId} · ${complete ? "complete" : "INCOMPLETE"} · seed ${info.seed} · active ${Math.round(runtimeMs)} ms`,
		`${rows.length} batches; ${summary.executed} cases executed; ${counts.calls} total calls (${Math.round(counts.executionMs)} ms).`,
		`${summary.correct} correct; ${confirmed.length} confirmed failures; ${inconclusive.length} inconclusive; ${summary.timeouts} timed out; ${summary.invalid} invalid; ${summary.exceptions} exceptions (can overlap confirmed).`,
		"",
		"## Functions and benchmark evaluation",
		`${detections} faulty functions detected; ${falsePositives} flagged controls. Only evaluate coverage on completed runs.`,
		...functions.map(
			(f) =>
				`- ${f.name} (${f.faulty ? "deliberately faulty" : "control"}): ${f.tested} cases, ${f.flagged ? "flagged" : f.decisive ? "not flagged" : "undetermined"}`,
		),
		"",
		"## Verified counterexamples and regressions",
		...counterexamples.map(
			(c) =>
				`- ${c.name}: ${c.original} → ${c.reduced}, ${c.category}, expected ${c.expected}, got ${JSON.stringify(c.actual)}. [Regression](${c.file})`,
		),
		"",
		"## Inconclusive",
		...inconclusive.map(
			(c) =>
				`- ${c.name}(${c.observation.input}): ${c.observation.oracle}, ${c.observation.verdict}`,
		),
		"",
		`Requested active budget: ${info.durationMs ?? "batch count only"}${info.durationMs ? " ms" : ""}. Failed attempts: ${result.infrastructureFailures.length}.`,
		"## Agents and recovery",
		...result.infrastructureFailures
			.filter((e) => e.event === "failed")
			.map((e) => `- ${e.timestamp} ${e.summary}`),
		...planner.map(
			(e) => `- ${e.timestamp} ${e.node} ${e.event} ${e.omegaRunId}`,
		),
		...agentHistory.map(
			(a) => `- ${a.agent} ${a.omegaRunId}: ${a.tools.join(", ")}`,
		),
		...recoveries.map((e) => `- ${e.timestamp} ${e.summary}`),
		"",
		"## Limitations",
		...limitations.map((text) => `- ${text}`),
		"",
	];
	writeArtifact(
		join(dir, "morning.json"),
		`${JSON.stringify(result, null, 2)}\n`,
	);
	writeArtifact(join(dir, "morning.md"), lines.join("\n"));
	return result;
}

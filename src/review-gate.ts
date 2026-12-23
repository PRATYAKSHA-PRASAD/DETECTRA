import { execFileSync } from "node:child_process";
import { candidate } from "./review-candidate.ts";

const project = "PRATYAKSHA-PRASAD_DETECTRA";
export const snapshotHelp =
	"Gatekeeper queries the public SonarCloud analysis on main. A stale or missing result blocks review.";

async function publicData(url: URL) {
	const response = await fetch(url, {
		redirect: "error",
		credentials: "omit",
		signal: AbortSignal.timeout(15000),
	});
	if (!response.ok) throw new Error("Public analysis unavailable");
	return response.json();
}

export async function latestAnalysis(
	read: (url: URL) => Promise<unknown> = publicData,
) {
	const url = new URL("https://sonarcloud.io/api/project_analyses/search");
	url.search = new URLSearchParams({
		project,
		branch: "main",
		ps: "1",
	}).toString();
	const search = await read(url);
	if (
		!record(search) ||
		!Array.isArray(search.analyses) ||
		!record(search.analyses[0])
	)
		throw new Error("No analysis");
	const latest = search.analyses[0];
	const analysisId = latest.key;
	if (
		typeof analysisId !== "string" ||
		!/^[A-Za-z0-9_-]{1,100}$/.test(analysisId) ||
		typeof latest.revision !== "string" ||
		!/^[a-f0-9]{40}$/.test(latest.revision)
	)
		throw new Error("Invalid analysis");
	const status = new URL(
		"https://sonarcloud.io/api/qualitygates/project_status",
	);
	status.searchParams.set("analysisId", analysisId);
	const gate = await read(status);
	return {
		project,
		branch: "main",
		search,
		analysisId,
		gate,
		revision: latest.revision,
	};
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sonarPassed(snapshot: unknown, head: string) {
	if (
		!record(snapshot) ||
		snapshot.project !== project ||
		snapshot.branch !== "main"
	)
		return false;
	const { search, analysisId, gate } = snapshot;
	if (
		!record(search) ||
		!record(search.paging) ||
		search.paging.pageIndex !== 1 ||
		!Array.isArray(search.analyses)
	)
		return false;
	const latest: unknown = search.analyses[0];
	if (
		!record(latest) ||
		latest.revision !== head ||
		typeof analysisId !== "string" ||
		!/^\S+$/.test(analysisId) ||
		latest.key !== analysisId
	)
		return false;
	if (!record(gate) || !record(gate.projectStatus)) return false;
	const { status, conditions, ignoredConditions } = gate.projectStatus;
	if (
		status !== "OK" ||
		(ignoredConditions !== undefined && ignoredConditions !== false) ||
		!Array.isArray(conditions) ||
		!conditions.every(record) ||
		conditions.some((row) => row.status !== "OK")
	)
		return false;
	const ratings = conditions.filter(
		(row) => row.metricKey === "new_security_rating",
	);
	const rating = ratings[0];
	return (
		ratings.length === 1 &&
		typeof rating?.actualValue === "string" &&
		/^1(?:\.0+)?$/.test(rating.actualValue)
	);
}

export function gitReader(root: string) {
	return (...args: string[]) =>
		execFileSync(
			"/usr/bin/git",
			[
				"--no-optional-locks",
				"--no-replace-objects",
				"-c",
				"core.fsmonitor=false",
				...args,
			],
			{
				cwd: root,
				env: { PATH: "/usr/bin:/bin" },
				encoding: "utf8",
				timeout: 5000,
				maxBuffer: 65536,
				stdio: "pipe",
			},
		);
}

// A clean status alone doesn't prove that an ignored or untracked candidate
// was analyzed. Compare the exact verified source with the commit's blob.
export function cleanHead(git: ReturnType<typeof gitReader>, source: string) {
	const head = git("rev-parse", "--verify", "HEAD").trimEnd();
	if (
		!/^[a-f0-9]{40}$/.test(head) ||
		git("branch", "--show-current") !== "main\n" ||
		git(
			"status",
			"--porcelain=v1",
			"--untracked-files=all",
			"--ignore-submodules=none",
		) !== "" ||
		git("cat-file", "blob", `${head}:${candidate}`) !== source
	)
		return null;
	return head;
}

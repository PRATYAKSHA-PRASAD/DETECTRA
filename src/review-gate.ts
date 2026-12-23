import { execFileSync } from "node:child_process";
import { candidate } from "./review-candidate.ts";

const project = "PRATYAKSHA-PRASAD_DETECTRA";
export const snapshotHelp = `Supply a trusted local JSON snapshot (outside the checkout). Minimum shape:
{
  "project": "${project}", "branch": "main",
  "search": {"paging":{"pageIndex":1},"analyses":[{"key":"<id>","revision":"<full HEAD>"}]},
  "analysisId": "<id>",
  "gate": {"projectStatus":{"status":"OK","conditions":[
    {"metricKey":"new_security_rating","status":"OK","actualValue":"1"}
  ]}}
}
search: public api/project_analyses/search response for project and branch, first page, newest first.
gate: public api/qualitygates/project_status response requested with analysisId = search.analyses[0].key.
Keep both responses intact. Project, branch and analysisId record request parameters.
Rating A is 1. Missing conditions block review. Offline snapshots cannot prove authenticity or freshness.`;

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
		ignoredConditions === true ||
		!Array.isArray(conditions) ||
		!conditions.every(record)
	)
		return false;
	const ratings = conditions.filter(
		(row) => row.metricKey === "new_security_rating",
	);
	const rating = ratings[0];
	return (
		ratings.length === 1 &&
		rating?.status === "OK" &&
		typeof rating.actualValue === "string" &&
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

import { execFileSync } from "node:child_process";
import { reviewPatch, visiblePatch } from "./change-review.ts";
import { step } from "./omega-step.ts";
import { askTirion } from "./review-candidate.ts";

export function decodeGit(bytes: Uint8Array) {
	return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
		bytes,
	);
}

function git(...args: string[]) {
	return decodeGit(
		execFileSync(
			"/usr/bin/git",
			["--no-replace-objects", "-c", "diff.relative=false", ...args],
			{
				cwd: process.cwd(),
				shell: false,
				timeout: 15000,
				maxBuffer: 65536,
			},
		),
	);
}

// Explicit public source and documentation scope. Exclude hidden paths,
// attributes, filters and repository metadata regardless of patch contents.
export function supportedPath(name: string) {
	if (name === ".github/workflows/check.yml") return true;
	if (
		!/^[A-Za-z0-9_./-]+$/.test(name) ||
		name.split("/").some((part) => !part || part.startsWith("."))
	)
		return false;
	return (
		[
			"README.md",
			"LICENSE",
			"ARCHITECTURE.md",
			"package.json",
			"package-lock.json",
			"tsconfig.json",
		].includes(name) ||
		(/^(src|tests|docs|examples)\//.test(name) &&
			/\.(ts|md|py|json|txt|csv|jsonl)$/.test(name))
	);
}

export function snapshot(read = git) {
	if (read("rev-parse", "--show-prefix") !== "\n")
		throw Error("Run at the repository root");
	if (read("status", "--porcelain", "--untracked-files=normal").trim())
		throw Error("Dirty checkout");
	const base = read("rev-parse", "--verify", "refs/remotes/origin/main").trim();
	if (read("rev-parse", "--verify", "HEAD").trim() !== base)
		throw Error("Run the reviewer from trusted main");
	const head = read("rev-parse", "--verify", "refs/detectra/review").trim();
	if (
		!/^[a-f0-9]{40}$/.test(base) ||
		!/^[a-f0-9]{40}$/.test(head) ||
		base === head ||
		read("merge-base", base, head).trim() !== base
	)
		throw Error("Update from main before review");
	// Refuse gitlinks and symlinks by Git mode, independently of display settings.
	const names = read(
		"diff",
		"--name-only",
		"-z",
		"--no-renames",
		"--ignore-submodules=none",
		base,
		head,
		"--",
	);
	if (
		!names.endsWith("\0") ||
		!names.slice(0, -1).split("\0").every(supportedPath)
	)
		throw Error("Unsupported change path");
	const modes = read(
		"diff",
		"--raw",
		"--no-renames",
		"--ignore-submodules=none",
		base,
		head,
		"--",
	);
	if (
		!modes.trim() ||
		modes
			.trimEnd()
			.split("\n")
			.some(
				(line) =>
					!/^:(?:000000|100644|100755) (?:000000|100644|100755) /.test(line),
			)
	)
		throw Error("Only regular text files can be reviewed");
	const patch = read(
		"diff",
		"--no-ext-diff",
		"--no-textconv",
		"--no-renames",
		"--binary",
		"--full-index",
		"--unified=5",
		"--no-color",
		"--submodule=short",
		"--ignore-submodules=none",
		base,
		head,
		"--",
	);
	return { base, head, patch: visiblePatch(patch) };
}

export async function reviewChange(capture = snapshot, ask = askTirion) {
	const before = capture();
	const result = await step(
		"change-reviewer",
		"review_with_tirion",
		() => reviewPatch(before.patch, before.head, ask),
		"Review the committed change",
	);
	const after = capture();
	if (
		before.head !== after.head ||
		before.base !== after.base ||
		before.patch !== after.patch
	)
		throw Error("Revision changed");
	return { ...result, base: before.base };
}
if (import.meta.main) {
	try {
		const result = await reviewChange();
		console.log(JSON.stringify(result, null, 2));
		if (result.decision !== "PASS") process.exitCode = 1;
	} catch {
		console.error(
			"HOLD: use a clean, up-to-date trusted main checkout with a small text diff and authenticated Tirion.",
		);
		process.exitCode = 1;
	}
}

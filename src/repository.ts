import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { trustedExecutable } from "./executables.ts";
import type { Target } from "./language.ts";
import { directory as checkedDirectory, readRegular } from "./paths.ts";

export type { Target } from "./language.ts";

const ignored = new Set([
	"node_modules",
	"venv",
	"__pycache__",
	"runs",
	"dist",
	"build",
]);

// The snapshot is used for both hashing and parsing, so edits can't change the
// input between those two operations. Source text stays out of agent prompts.
export function snapshot(directory: string) {
	const root = checkedDirectory(resolve(directory));
	if (!lstatSync(root).isDirectory())
		throw new Error("Expected a repository directory, not a link");
	const files: { path: string; source: string }[] = [];
	let remaining = 1024 * 1024;
	let entries = 10000;
	function visit(dir: string, depth: number) {
		if (depth > 32) throw new Error("Repository too deep");
		for (const name of readdirSync(dir).sort()) {
			if (--entries < 0) throw new Error("Too many repository entries");
			if (name.startsWith(".") || ignored.has(name)) continue;
			const path = join(dir, name);
			const stat = lstatSync(path);
			if (stat.isDirectory()) visit(path, depth + 1);
			if (!stat.isFile() || !name.endsWith(".py")) continue;
			remaining -= stat.size;
			if (remaining < 0 || files.length >= 100)
				throw new Error("Python snapshot exceeds 1 MiB or 100 files");
			files.push({
				path: relative(root, path),
				source: readRegular(path),
			});
		}
	}
	visit(root, 0);
	const input = JSON.stringify(files);
	const digest = createHash("sha256").update(input).digest("hex");
	return { digest, input, count: files.length };
}

export function discover(input: string): Target[] {
	const script = fileURLToPath(new URL("./discover.py", import.meta.url));
	const result = spawnSync(trustedExecutable("python3"), ["-I", "-S", script], {
		input,
		encoding: "utf8",
		timeout: 5000,
		env: { PATH: "/usr/bin:/bin" },
	});
	if (result.status !== 0)
		throw new Error(
			"Discovery failed: check Python, syntax, limits and conflicting examples",
		);
	const targets: Target[] = JSON.parse(result.stdout);
	if (!targets.length || targets.length > 32 || result.stdout.length > 24000) {
		throw new Error(
			"Expected 1–32 supported targets and at most 24 KB of contracts",
		);
	}
	return targets;
}

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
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
	const root = checkedDirectory(directory);
	const files: { path: string; source: string }[] = [];
	let remaining = 1024 * 1024;
	let entries = 10000;
	function visit(dir: string, depth: number) {
		if (depth > 32) throw new Error("Repository too deep");
		const children = readdirSync(dir, { withFileTypes: true });
		// Preserve the snapshot's code-unit order, independent of locale.
		children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
		for (const child of children) {
			if (--entries < 0) throw new Error("Too many repository entries");
			const { name } = child;
			if (name.startsWith(".") || ignored.has(name)) continue;
			const path = join(dir, name);
			if (child.isDirectory()) visit(checkedDirectory(path), depth + 1);
			if (!child.isFile() || !name.endsWith(".py")) continue;
			if (files.length >= 100)
				throw new Error("Python snapshot exceeds 100 files");
			const source = readRegular(path, remaining);
			remaining -= Buffer.byteLength(source);
			files.push({ path: relative(root, path), source });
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

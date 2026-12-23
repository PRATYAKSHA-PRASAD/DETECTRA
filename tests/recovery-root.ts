import {
	lstatSync,
	mkdtempSync,
	readdirSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const base = realpathSync(tmpdir());
const prefix = "detectra-recovery-";

export function createRecoveryRoot(t: TestContext) {
	const root = mkdtempSync(join(base, prefix));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

// The parent selects the fresh directory via fork's cwd, not a path message.
// Only the parent retains the authority to clean it up after recovery.
export function workerRoot() {
	const root = process.cwd();
	const stat = lstatSync(root);
	if (
		!process.connected ||
		process.argv.length !== 2 ||
		dirname(root) !== base ||
		!basename(root).startsWith(prefix) ||
		!/^[A-Za-z0-9]{6}$/.test(basename(root).slice(prefix.length)) ||
		!stat.isDirectory() ||
		stat.uid !== process.getuid?.() ||
		(stat.mode & 0o777) !== 0o700 ||
		readdirSync(root).length !== 0
	)
		throw new Error(
			"Expected a fresh private recovery directory from the test harness",
		);
	// The planner and hunt resolve their pinned fixtures relative to the project.
	process.chdir(fileURLToPath(new URL("../", import.meta.url)));
	return root;
}

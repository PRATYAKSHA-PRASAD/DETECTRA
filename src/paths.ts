import {
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
	type Stats,
	writeFileSync,
} from "node:fs";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	parse,
	relative,
	resolve,
	sep,
} from "node:path";
import { fileURLToPath } from "node:url";

export function runId(value: unknown, message = "Invalid run ID"): string {
	if (
		typeof value !== "string" ||
		!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value) ||
		/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value)
	)
		throw new Error(message);
	return value;
}

function inside(root: string, path: string) {
	const delta = relative(root, path);
	return delta !== ".." && !delta.startsWith(`..${sep}`) && !isAbsolute(delta);
}

// CLI input never sets the trust boundary. An external checkout requires an
// explicit, operator-controlled root, not an additional command-line argument.
export function repositoryRoot(value: string) {
	const project = fileURLToPath(new URL("../", import.meta.url));
	const allowed = [process.cwd(), resolve(project)];
	const external = process.env.DETECTRA_REPO_ROOT;
	if (external && isAbsolute(external) && resolve(external) === external)
		allowed.push(external);
	const requested = resolve(value);
	const base = allowed.find(
		(root) => root !== parse(root).root && inside(root, requested),
	);
	if (!base) throw new Error("Repository outside authorized roots");
	const canonical = directory(value);
	if (!inside(base, canonical))
		throw new Error("Repository outside authorized roots");
	return canonical;
}

// Never recursively create directories through an unchecked link. Production
// roots are fixed by the CLI; library callers supply their own trusted roots.
export function directory(path: string, create = false) {
	if (!path || /[\\\0]/.test(path) || path.split(sep).includes(".."))
		throw new Error("Unsafe directory");
	const absolute = resolve(path);
	const root = parse(absolute).root;
	let current = root;
	for (const component of absolute
		.slice(root.length)
		.split(sep)
		.filter(Boolean)) {
		current = join(current, component);
		const existing = lstatSync(current, { throwIfNoEntry: false });
		if (!existing && create) mkdirSync(current, { mode: 0o700 });
		const stat = existing ?? lstatSync(current);
		if (!stat.isDirectory()) throw new Error("Unsafe directory");
	}
	const canonical = realpathSync.native(absolute);
	if (canonical !== absolute) throw new Error("Unsafe directory");
	return canonical;
}

function owned(stat: Stats) {
	if ((stat.mode & 0o022) !== 0 || stat.uid !== process.getuid?.())
		throw new Error("Unsafe run directory or file ownership or permissions");
}

function runFolder(path: string, create: boolean) {
	const folder = directory(path, create);
	owned(lstatSync(folder));
	return folder;
}

export function runDirectory(
	root: string,
	mode: string,
	id: string,
	create = false,
) {
	const name = runId(id);
	if (
		!["offline", "local", "live", "docker", "simulation"].includes(mode) ||
		!root ||
		root.split(/[\\/]/).includes("..") ||
		/[?#\0]|^file:/i.test(root)
	)
		throw new Error("Unsafe run root");
	if (/[?#\0]/.test(resolve(root))) throw new Error("Unsafe run root");
	// Check each parent before creating anything beneath it.
	const base = runFolder(root, create);
	const parent = runFolder(join(base, mode), create);
	const path = resolve(parent, name);
	if (!inside(base, path) || dirname(path) !== parent)
		throw new Error("Unsafe run directory");
	return runFolder(path, create);
}

// Only inspect a single leaf beneath a checked canonical parent. Missing
// files are permitted for creation, never links (including dangling ones).
function regular(parent: string, name: string) {
	const path = resolve(parent, name);
	if (
		!name ||
		/[\\/\0]/.test(name) ||
		dirname(path) !== parent ||
		basename(path) !== name
	)
		throw new Error("Unsafe filename");
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (
		stat &&
		(!stat.isFile() || stat.nlink !== 1 || realpathSync.native(path) !== path)
	)
		throw new Error("Unsafe linked file");
	return { path, stat };
}

export function databaseFile(dir: string) {
	const parent = runFolder(dir, false);
	if (/[?#\0]/.test(parent)) throw new Error("Unsafe SQLite path");
	for (const name of [
		"state.sqlite-journal",
		"state.sqlite-shm",
		"state.sqlite-wal",
	]) {
		const { stat } = regular(parent, name);
		if (stat) owned(stat);
	}
	const { path, stat } = regular(parent, "state.sqlite");
	if (!stat) {
		const flags =
			constants.O_CREAT |
			constants.O_EXCL |
			constants.O_WRONLY |
			constants.O_NOFOLLOW;
		closeSync(openSync(path, flags, 0o600));
	}
	const file = regular(parent, "state.sqlite");
	if (!file.stat) throw new Error("Missing SQLite file");
	owned(file.stat);
	return file.path;
}

export function artifactPath(path: string) {
	const parent = runFolder(dirname(path), false);
	const name = basename(path);
	if (
		!["plan.json", "events.jsonl", "morning.json", "morning.md"].includes(
			name,
		) &&
		!(basename(parent) === "regressions" && /^test_[a-z0-9_-]+\.py$/.test(name))
	)
		throw new Error("Unsafe artifact name");
	const file = regular(parent, name);
	if (file.stat) owned(file.stat);
	return file.path;
}

function withFile<T>(
	path: string,
	flags: number,
	use: (fd: number, stat: Stats) => T,
) {
	const file = regular(directory(dirname(path)), basename(path));
	if (!file.stat) throw new Error("Missing regular file");
	const fd = openSync(
		file.path,
		flags | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		if (
			!stat.isFile() ||
			stat.nlink !== 1 ||
			stat.dev !== file.stat.dev ||
			stat.ino !== file.stat.ino
		)
			throw new Error("Unsafe file");
		return use(fd, stat);
	} finally {
		closeSync(fd);
	}
}

export function appendEvent(dir: string, line: string) {
	const path = join(runFolder(dir, false), "events.jsonl");
	withFile(path, constants.O_WRONLY | constants.O_APPEND, (fd, stat) => {
		owned(stat);
		writeFileSync(fd, `${line}\n`);
	});
}

export function readRegular(path: string, limit = Infinity) {
	return withFile(path, constants.O_RDONLY, (fd, stat) => {
		if (stat.size > limit) throw new Error("Python snapshot exceeds 1 MiB");
		return readFileSync(fd, "utf8");
	});
}

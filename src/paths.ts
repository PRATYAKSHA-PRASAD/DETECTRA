import {
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	realpathSync,
} from "node:fs";
import {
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
	const allowed = [process.cwd(), project];
	const external = process.env.DETECTRA_REPO_ROOT;
	if (external && isAbsolute(external)) allowed.push(external);
	const path = resolve(value);
	if (
		!value ||
		value.split(/[\\/]/).includes("..") ||
		!allowed.some((base) => inside(resolve(base), path)) ||
		realpathSync(path) !== path
	)
		throw new Error("Repository outside authorized roots");
	return path;
}

// Never recursively create directories through an unchecked link. Production
// roots are fixed by the CLI; library callers supply their own trusted roots.
export function directory(path: string, create = false) {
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
	return absolute;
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
	const base = resolve(root);
	const path = resolve(base, mode, name);
	if (!inside(base, path) || dirname(path) !== join(base, mode))
		throw new Error("Unsafe run directory");
	const target = directory(path, create);
	for (const folder of [base, dirname(target), target]) {
		const stat = lstatSync(folder);
		if ((stat.mode & 0o022) !== 0 || stat.uid !== process.getuid?.())
			throw new Error("Unsafe run directory ownership or permissions");
	}
	return target;
}

export function regular(path: string) {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (stat && (!stat.isFile() || stat.nlink !== 1))
		throw new Error("Unsafe linked file");
	return stat;
}

export function databaseFile(dir: string) {
	const file = join(directory(dir), "state.sqlite");
	if (!isAbsolute(file) || /[?#\0]/.test(file))
		throw new Error("Unsafe SQLite path");
	for (const suffix of ["-journal", "-shm", "-wal"]) regular(file + suffix);
	if (!regular(file)) closeSync(openSync(file, "wx", 0o600));
	return file;
}

export function readRegular(path: string) {
	directory(dirname(path));
	if (!regular(path)) throw new Error("Missing regular file");
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unsafe file");
		return readFileSync(fd, "utf8");
	} finally {
		closeSync(fd);
	}
}

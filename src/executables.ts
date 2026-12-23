import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

// Never search PATH, npm's project-local .bin, or the submitted repository.
// The active Node installation may be user-owned (e.g. nvm); OS tools may not.
export function trustedExecutable(
	name: "node" | "omega" | "python3" | "docker",
) {
	const system = ["/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"];
	const candidates =
		name === "node"
			? [dirname(process.execPath)]
			: name === "omega"
				? [dirname(process.execPath), ...system]
				: system;
	for (const base of candidates) {
		const executable = name === "node" ? process.execPath : join(base, name);
		if (!statSync(executable, { throwIfNoEntry: false })) continue;
		const path = realpathSync(executable);
		const userOwned =
			name === "node" ||
			(name === "omega" && base === dirname(process.execPath));
		for (let part = path; ; part = dirname(part)) {
			const stat = statSync(part);
			if (
				(stat.mode & 0o022) !== 0 ||
				(stat.uid !== 0 && !(userOwned && stat.uid === process.getuid?.()))
			)
				throw new Error(`Unsafe ${name} installation`);
			if (dirname(part) === part) break;
		}
		if (!statSync(path).isFile()) throw new Error(`Invalid ${name} executable`);
		accessSync(path, constants.X_OK);
		return path;
	}
	throw new Error(`Missing trusted ${name} executable`);
}

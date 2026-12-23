import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { trustedExecutable } from "./executables.ts";
import type { Actual, Execute } from "./language.ts";

export type { Actual, Execute } from "./language.ts";
export const image = "python:3.12-slim";
const worker = readFileSync(new URL("./container.py", import.meta.url), "utf8");
const limits = {
	encoding: "utf8",
	maxBuffer: 16384,
	timeout: 10000,
	killSignal: "SIGKILL",
} as const;

export function imageId() {
	const check = spawnSync(
		trustedExecutable("docker"),
		["image", "inspect", "--format", "{{.Id}}", image],
		limits,
	);
	const id = check.stdout?.trim();
	if (check.status !== 0 || !/^sha256:[0-9a-f]{64}$/.test(id))
		throw new Error(
			`Docker unavailable: check non-sudo daemon access and local ${image} image`,
		);
	return id;
}

export function dockerArgs(id: string, name: string) {
	return [
		"run",
		"--rm",
		"--name",
		name,
		"--pull=never",
		"--network=none",
		"--read-only",
		"--user=65534:65534",
		"--cap-drop=ALL",
		"--security-opt=no-new-privileges:true",
		"--cpus=0.5",
		"--memory=96m",
		"--memory-swap=96m",
		"--pids-limit=16",
		"--ulimit",
		"nofile=64:64",
		"--ulimit",
		"core=0:0",
		"--ulimit",
		"cpu=3:4",
		"--log-driver=none",
		"-i",
		id,
		"python",
		"-I",
		"-B",
		"-S",
		"-c",
		worker,
	];
}

export function serialize(source: string, name: string, input: number) {
	if (!/^[a-z][a-z0-9_]{0,63}$/.test(name) || !Number.isSafeInteger(input))
		throw new Error("Invalid invocation");
	return JSON.stringify({ source, name, input });
}

export function classifyException(name: unknown): Actual {
	if (typeof name !== "string" || !/^[A-Za-z_]\w{0,63}$/.test(name))
		throw new Error("Invalid exception name");
	return { kind: "exception", name };
}

export function parseOutcome(text: string): Actual {
	const result = JSON.parse(text);
	if (result?.kind === "value" && Number.isSafeInteger(result.value))
		return { kind: "value", value: result.value };
	if (result?.kind === "exception") return classifyException(result.name);
	if (result?.kind === "timeout" || result?.kind === "unsupported")
		return { kind: result.kind };
	throw new Error("Invalid container response");
}

export function dockerExecutor(source: string, id: string): Execute {
	if (!/^sha256:[0-9a-f]{64}$/.test(id) || Buffer.byteLength(source) > 65536)
		throw new Error("Invalid image ID or source size");
	const executable = trustedExecutable("docker");
	return (name, input) => {
		const container = `detectra-${randomUUID()}`;
		const result = spawnSync(executable, dockerArgs(id, container), {
			...limits,
			input: serialize(source, name, input),
		});
		if (result.error || result.signal) {
			spawnSync(executable, ["rm", "-f", container], limits);
			throw new Error(
				"Container transport timeout, output limit or launch failure",
			);
		}
		// Startup errors, OOM kills and malformed output are not evidence of a bug.
		if (result.status !== 0)
			throw new Error("Container unavailable or exited unexpectedly");
		return parseOutcome(result.stdout);
	};
}

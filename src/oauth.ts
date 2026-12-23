import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelProvider } from "@future-agi/omega-core";
import { trustedExecutable } from "./executables.ts";

export const fixtureDigest =
	"45653c91ff2c94454ac27e9d5eb673b2ceae0ec4863307d0827a2516ee2d4ae9";

export function hasOAuth(status: unknown) {
	return (
		!!status &&
		typeof status === "object" &&
		"vendors" in status &&
		Array.isArray(status.vendors) &&
		status.vendors.some(
			(entry) =>
				entry?.vendor === "openai" &&
				entry.configured === true &&
				entry.authMode === "oauth",
		)
	);
}

export function answer(stdout: string): string {
	const records = stdout
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	const turns = records.filter((record) => typeof record?.content === "string");
	const [turn] = turns;
	if (
		turns.length !== 1 ||
		!turn.runId ||
		turn.interrupted ||
		turn.toolCalls?.length !== 0 ||
		turn.toolResults?.length !== 0 ||
		turn.outputTruncation
	) {
		throw new Error("Expected one complete, tool-free Omega turn");
	}
	return turn.content;
}

// Omega CLI owns OAuth and refresh. Do not read its credential store, forward
// API keys, use the target as cwd, or persist CLI transcripts in the repo.
function invoke(cwd: string, args: string[], input = "") {
	const result = spawnSync(
		process.execPath,
		[trustedExecutable("omega"), ...args],
		{
			cwd,
			input,
			encoding: "utf8",
			timeout: 120000,
			killSignal: "SIGKILL",
			maxBuffer: 4 * 1024 * 1024,
			env: {
				PATH: "/usr/bin:/bin",
				HOME: process.env.HOME,
				OMEGA_HOME: process.env.OMEGA_HOME,
				OMEGA_TELEMETRY: "0",
				OMEGA_FI_TRACING: "off",
				OMEGA_NO_UPDATE_CHECK: "1",
			},
		},
	);
	if (result.status !== 0) {
		const detail = `${result.stderr} ${result.stdout}`.toLowerCase();
		const category = [
			"rate limit",
			"429",
			"expired",
			"401",
			"403",
			"fetch failed",
			"timeout",
			"unsupported",
			"not supported",
			"login",
			"auth",
		].find((term) => detail.includes(term));
		throw new Error(
			`Omega CLI failed: ${category ?? (result.error ? "process error" : "check setup")}`,
		);
	}
	return result.stdout;
}

export function subscription(): ModelProvider {
	let verified = false;
	return {
		id: "openai-oauth",
		supports: ["text"],
		async generate(request) {
			const input = request.messages.findLast(
				(message) => message.role === "user",
			)?.content;
			if (typeof input !== "string") throw new Error("Expected agent input");
			const dir = mkdtempSync(join(tmpdir(), "detectra-omega-"));
			try {
				if (!verified) {
					const status = JSON.parse(invoke(dir, ["auth", "status", "--json"]));
					if (!hasOAuth(status))
						throw new Error("Omega CLI failed: OAuth login required");
					verified = true;
				}
				const format =
					request.agent.id === "architect"
						? "Use small integers between -10000 and 10000. At most 8 per function. Example shape: [[2,3],[5,6]]."
						: "Return one quoted risk label for each function.";
				const prompt = `Do not use tools. ${request.agent.instructions} Data: ${input}\n${format} Output raw JSON only, without markdown, prose or backticks.`;
				const text = invoke(
					dir,
					[
						"chat",
						"--backend",
						"openai",
						"--lean",
						"--no-learning",
						"--no-memory-blocks",
						"--no-learned-skills",
						"--no-forge-tools",
						"--preaction-deny",
						"--sandbox-network",
						"off",
						"--max-turns",
						"1",
						"--max-retries",
						"0",
						"--json",
						"--input-format",
						"jsonl",
					],
					`${JSON.stringify(prompt)}\n`,
				);
				return { content: answer(text) };
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	};
}

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { benchmarks, observe } from "./contracts.ts";
import type { dockerExecutor } from "./docker.ts";
import { directory } from "./paths.ts";

export const candidate = "examples/review/benchmark.py";
// The local Python image ID recorded in night-01, not a mutable tag.
const image =
	"sha256:723f5e668f1236dad0dddf33cafd94cf6761ae91d42885cc04213133fb41d6d9";

// Fixed night-01 regressions. Neither the evidence tree nor repository text
// goes to the model. Only these local templates can reach the candidate.
const fixes = {
	cartons_faulty: {
		argument: "items",
		input: 12,
		observed: 2,
		expected: 1,
		contract: "Minimum cartons holding 12 items each; zero items needs none.",
		options: {
			ceiling_division: "(items + 11) // 12",
			count_remainder: "items // 12 + (items % 12 != 0)",
		},
	},
	postage_faulty: {
		argument: "grams",
		input: 500,
		observed: 425,
		expected: 350,
		contract:
			"350 cents through 500 grams, then 75 per started extra 500 grams.",
		options: {
			inclusive_base:
				"350 if grams <= 500 else 350 + 75 * ((grams - 1) // 500)",
			round_up_excess: "350 + 75 * ((max(0, grams - 500) + 499) // 500)",
		},
	},
	checkout_faulty: {
		argument: "cents",
		input: 5000,
		observed: 5000,
		expected: 4500,
		contract: "Subtract ten percent rounded down starting at 5000 cents.",
		options: {
			inclusive_discount: "cents - cents // 10 if cents >= 5000 else cents",
			exclude_below: "cents if cents < 5000 else cents - cents // 10",
		},
	},
};
const cases = Object.entries(fixes);
const prompt = `Use only this data. No tools, files, edits, or code. Choose a boundary correction for each failed regression. Inputs are integers 0..100000. Return ONLY one JSON object mapping each function name to one of its option strings, no Markdown.
${JSON.stringify(cases.map(([name, { options, ...item }]) => ({ name, ...item, options: Object.keys(options) })))}`;

export async function askTirion(text: string) {
	const home = homedir();
	const request = promisify(execFile)(
		"tirion",
		[
			"--mode",
			"ask",
			"--prompt",
			text,
			"--prompt-permission-mode",
			"fail-on-ask",
			"--deny-tool",
			"*",
			"--no-subagents",
			"--no-memory-auto-save",
			"--shell-sandbox",
			"required",
			"--ephemeral",
			"--quiet",
		],
		{
			cwd: new URL("../", import.meta.url),
			shell: false,
			timeout: 90000,
			killSignal: "SIGKILL",
			maxBuffer: 16384,
			env: {
				HOME: home,
				PATH: `${home}/.local/bin:/usr/local/bin:/usr/bin:/bin`,
			},
		},
	);
	// Headless Tirion prepends piped stdin to --prompt and waits for EOF.
	request.child.stdin?.end();
	return (await request).stdout;
}

export async function propose(root: string, ask: typeof askTirion) {
	const path = join(root, candidate);
	directory(dirname(path), true);
	if (lstatSync(path, { throwIfNoEntry: false }))
		throw new Error("Candidate exists");
	const reply: unknown = JSON.parse(await ask(prompt));
	if (
		!reply ||
		typeof reply !== "object" ||
		Array.isArray(reply) ||
		Object.keys(reply).length !== cases.length
	)
		throw new Error("Invalid proposal");
	const choices: Record<string, string> = {};
	const functions = cases.map(([name, { argument, options }]) => {
		const choice = Object.entries(reply).find(([key]) => key === name)?.[1];
		const selected = Object.entries(options).find(([key]) => key === choice);
		if (!selected) throw new Error("Invalid correction");
		choices[name] = selected[0];
		return `def ${name}(${argument}: int) -> int:\n    return ${selected[1]}\n`;
	});
	writeFileSync(path, functions.join("\n\n"), { flag: "wx", mode: 0o600 });
	return { candidate, choices };
}

export function verifyCandidate(
	source: string,
	isolate: typeof dockerExecutor,
) {
	const execute = isolate(source, image);
	const checks = cases.flatMap(([name, { input, expected }]) => {
		const contract = benchmarks.find((item) => item.name === name);
		if (contract?.reference?.(input) !== expected)
			throw new Error("Contract drift");
		return [input - 1, input, input + 1].map((n) => ({
			name,
			...observe(contract, n, execute),
		}));
	});
	return {
		image,
		sha256: createHash("sha256").update(source).digest("hex"),
		checks,
		passed: checks.every((check) => check.verdict === "correct"),
	};
}

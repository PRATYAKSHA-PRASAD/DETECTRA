#!/usr/bin/env node
import { parseArgs } from "node:util";
import { repositoryRoot, runId } from "./paths.ts";
import { run } from "./workflow.ts";

const usage =
	"npm run demo -- [--repo examples/night_depot] [--id night-depot] [--local | --live]";

async function main() {
	const { values } = parseArgs({
		options: {
			repo: { type: "string", default: "examples/night_depot" },
			id: { type: "string", default: "night-depot" },
			live: { type: "boolean", default: false },
			local: { type: "boolean" },
			help: { type: "boolean" },
		},
	});
	if (values.help) {
		console.log(usage);
		return;
	}
	const model = values.local ? process.env.OMEGA_MODEL : undefined;
	if (
		values.local &&
		(!model || !/^[\w.:-]{1,100}$/.test(model) || /cloud/i.test(model))
	) {
		console.error("Set OMEGA_MODEL to an installed, local-only Ollama model.");
		process.exitCode = 1;
		return;
	}
	if (values.local && values.live) throw new Error("Select one mode");
	console.log(
		`Detectra · ${values.live ? "Omega OpenAI OAuth" : model ? "local model" : "offline deterministic provider (not AI evidence)"}`,
	);
	const result = await run({
		repo: repositoryRoot(values.repo),
		runId: runId(values.id),
		root: "runs",
		live: values.live,
		...(model ? { localModel: model } : {}),
	});
	console.log(result.summary);
	console.log(
		`Plan and log: ${result.dir}/plan.json, ${result.dir}/events.jsonl`,
	);
}

try {
	await main();
} catch (error) {
	// Never echo untrusted source, model replies, environment or SDK errors.
	const message = error instanceof Error ? error.message : "";
	if (message.startsWith("Run input changed;"))
		console.error("Run input changed; restore it or use a new --id.");
	else if (
		message.startsWith("Agent reply rejected:") ||
		message === "Expected one complete, tool-free Omega turn"
	)
		console.error(`${message}. Retry the same run ID.`);
	else if (message.startsWith("Omega CLI failed: "))
		console.error(`${message}. Check omega auth status and network access.`);
	else if (message === "Live mode requires original Night Depot")
		console.error(message);
	else if (message === "database is locked")
		console.error("Another worker owns this run.");
	else
		console.error(
			`Run failed. Check the arguments, repository, Python and provider. See the last started task in events.jsonl if present.\n${usage}`,
		);
	process.exitCode = 1;
}

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { hunt } from "./schedule.ts";
import type { Worker } from "./supervision.ts";

const usage =
	"npm run hunt -- --id benchmark --seed 42 --rounds 2 --size 4 [--minutes N] [--local]";
try {
	const { values } = parseArgs({
		options: {
			id: { type: "string", default: "benchmark" },
			seed: { type: "string", default: "42" },
			rounds: { type: "string", default: "2" },
			size: { type: "string", default: "4" },
			minutes: { type: "string" },
			local: { type: "boolean" },
			supervised: { type: "boolean" },
			help: { type: "boolean" },
		},
	});
	if (values.help) console.log(usage);
	else {
		if (
			![values.seed, values.rounds, values.size].every((s) => /^\d+$/.test(s))
		)
			throw new Error("Invalid hunt settings");
		if (values.minutes !== undefined && !/^\d+$/.test(values.minutes))
			throw new Error("Invalid minutes");
		const model = values.local ? process.env.OMEGA_MODEL : undefined;
		if (values.local && !model) throw new Error("Missing local model");
		let worker: Worker | undefined;
		if (values.supervised) {
			if (process.stdin.isTTY) throw new Error("Missing supervisor");
			const launch = JSON.parse(readFileSync(0, "utf8"));
			if (launch.parent !== process.ppid) throw new Error("Invalid supervisor");
			worker = { ...launch, pid: process.pid };
		}
		const report = await hunt(
			{
				root: "runs",
				runId: values.id,
				seed: Number(values.seed),
				rounds: Number(values.rounds),
				size: Number(values.size),
				...(values.minutes !== undefined
					? { durationMs: Number(values.minutes) * 60000 }
					: {}),
				...(model ? { localModel: model } : {}),
			},
			undefined,
			worker,
		);
		console.log(
			model
				? "Docker benchmark · local planner"
				: "Docker benchmark · deterministic Omega agents",
			report.summary,
		);
		console.log(`Report: runs/docker/${report.runId}/morning.md`);
		if (report.durationReached === false) {
			console.error(
				"Input budget exhausted before the requested active duration.",
			);
			process.exitCode = 2;
		}
	}
} catch (error) {
	const message = error instanceof Error ? error.message : "";
	if (message.startsWith("Docker unavailable:")) console.error(message);
	else if (message.startsWith("Run input changed;"))
		console.error(
			"Inputs, image or settings changed. Restore them or choose a new --id.",
		);
	else
		console.error(
			`Hunt failed. Check settings, Docker access and events.jsonl. Retry with identical settings.\n${usage}`,
		);
	process.exitCode = 1;
}

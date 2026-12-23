import { readSync } from "node:fs";
import { huntOptions } from "./hunt-options.ts";
import { hunt } from "./schedule.ts";
import { workerRequest } from "./supervision.ts";

const usage =
	"npm run hunt -- --id benchmark --seed 42 --rounds 2 --size 4 [--minutes N] [--local]";

function readLaunch() {
	if (process.stdin.isTTY) throw new Error("Missing supervisor");
	const buffer = Buffer.alloc(4096);
	let length = 0;
	while (length < buffer.length) {
		const count = readSync(0, buffer, length, buffer.length - length, null);
		if (!count) return workerRequest(buffer.toString("utf8", 0, length));
		length += count;
	}
	throw new Error("Oversized supervisor request");
}

try {
	const args = process.argv.slice(2);
	const launch =
		args.length === 1 && args[0] === "--supervised" ? readLaunch() : undefined;
	const settings = launch?.settings ?? huntOptions(args, "hunt");
	if (!settings) console.log(usage);
	else {
		const report = await hunt(settings, undefined, launch?.worker);
		console.log(
			settings.localModel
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

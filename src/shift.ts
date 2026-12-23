import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runId } from "./paths.ts";
import type { Worker } from "./supervision.ts";

export function supervise(
	launch: () => { status: number | null; signal: NodeJS.Signals | null },
	notify: () => void,
) {
	for (let attempt = 0; ; attempt++) {
		const result = launch();
		if (result.status === 0 || result.status === 2) return result.status;
		if (
			result.signal === "SIGINT" ||
			result.signal === "SIGTERM" ||
			result.signal === "SIGHUP" ||
			attempt >= 2
		)
			return 1;
		notify();
	}
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			id: { type: "string" },
			minutes: { type: "string" },
			seed: { type: "string", default: "42" },
			local: { type: "boolean" },
		},
	});
	if (
		!values.id ||
		!values.minutes ||
		!/^\d+$/.test(values.minutes) ||
		Number(values.minutes) < 1 ||
		Number(values.minutes) > 720
	) {
		console.error("Specify --id NAME --minutes 1..720 [--seed N] [--local]");
		process.exitCode = 1;
	} else {
		const args = [
			fileURLToPath(new URL("./hunt.ts", import.meta.url)),
			"--id",
			runId(values.id),
			"--minutes",
			values.minutes,
			"--seed",
			values.seed,
			"--rounds",
			"1000",
			"--size",
			"16",
		];
		if (values.local) args.push("--local");
		const session = randomUUID();
		let generation = 0;
		let previous: Worker["previous"];
		args.push("--supervised");
		process.exitCode = supervise(
			() => {
				// Pass the launch record on a private stdin pipe, not through persistent
				// environment variables, the command line or a reusable run file.
				const input = JSON.stringify({
					session,
					parent: process.pid,
					generation,
					previous,
				});
				const result = spawnSync(process.execPath, args, {
					input,
					stdio: ["pipe", "inherit", "inherit"],
				});
				previous = {
					pid: result.pid,
					status: result.status,
					signal: result.signal,
				};
				generation++;
				return result;
			},
			() =>
				console.error(
					new Date().toISOString(),
					"Worker failed; reopening the same checkpoint.",
				),
		);
	}
}

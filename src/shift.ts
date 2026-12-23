import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { trustedExecutable } from "./executables.ts";
import { huntOptions } from "./hunt-options.ts";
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

export function shift(args: string[]) {
	const settings = huntOptions(args, "shift");
	const node = trustedExecutable("node");
	const script = fileURLToPath(new URL("./hunt.ts", import.meta.url));
	const env: NodeJS.ProcessEnv = { ...process.env, PATH: "/usr/bin:/bin" };
	delete env.NODE_OPTIONS;
	delete env.NODE_PATH;
	const session = randomUUID();
	let generation = 0;
	let previous: Worker["previous"];
	return supervise(
		() => {
			// Pass the launch record on a private stdin pipe, not through persistent
			// environment variables, the command line or a reusable run file.
			const input = JSON.stringify({
				settings,
				session,
				parent: process.pid,
				generation,
				previous,
			});
			const result = spawnSync(node, [script, "--supervised"], {
				shell: false,
				env,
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

if (import.meta.main) {
	try {
		process.exitCode = shift(process.argv.slice(2));
	} catch {
		console.error(
			"Check the Node installation and specify --id NAME --minutes 1..720 [--seed N] [--local]",
		);
		process.exitCode = 1;
	}
}

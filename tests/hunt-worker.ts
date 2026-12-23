import { hunt } from "../src/schedule.ts";

const root = process.argv[2];
if (!root) throw new Error("Temporary directory required");
await hunt(
	{ root, runId: "resume", seed: 35, rounds: 2, size: 2 },
	(name, n) => {
		if (name === "cartons_faulty" && n === 1)
			process.kill(process.pid, "SIGKILL");
		return { kind: "value", value: Math.ceil(n / 12) };
	},
);

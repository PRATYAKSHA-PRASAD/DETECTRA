import { hunt } from "../src/schedule.ts";
import { workerRoot } from "./recovery-root.ts";

const root = workerRoot();
await hunt(
	{ root, runId: "resume", seed: 35, rounds: 2, size: 2 },
	(name, n) => {
		if (name === "cartons_faulty" && n === 1)
			process.kill(process.pid, "SIGKILL");
		return { kind: "value", value: Math.ceil(n / 12) };
	},
);

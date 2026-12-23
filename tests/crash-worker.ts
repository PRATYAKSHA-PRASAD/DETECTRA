import { provider } from "../src/agents.ts";
import { run } from "../src/workflow.ts";
import { workerRoot } from "./recovery-root.ts";

const root = workerRoot();
const offline = provider();
await run(
	{ repo: "examples/night_depot", runId: "recovery", root },
	{
		id: offline.id,
		supports: offline.supports,
		async generate(request) {
			if (request.agent.id === "architect") {
				process.send?.("planning");
				// Block only the test provider so the parent kills a known in-flight call.
				await new Promise(() => setInterval(() => {}, 1000));
			}
			return offline.generate(request);
		},
	},
);

import { createHash } from "node:crypto";
import { join } from "node:path";
import { challenge, investigate } from "./batches.ts";
import { benchmarks, type Contract } from "./contracts.ts";
import type { Execute } from "./language.ts";
import { ledger } from "./ledger.ts";
import { readRegular, runId as validateId } from "./paths.ts";
import type { Plan } from "./planning.ts";
import { nightDepot } from "./python.ts";
import {
	type Completed,
	type PlannerEvent,
	type RunInfo,
	report,
} from "./report.ts";
import { openStore } from "./store.ts";
import { automatic, type Worker } from "./supervision.ts";
import { run } from "./workflow.ts";

const { repo, adapter } = nightDepot;
export type Settings = {
	root: string;
	runId: string;
	seed: number;
	rounds: number;
	size: number;
	durationMs?: number;
	localModel?: string;
};
function validate({
	runId,
	seed,
	rounds,
	size,
	durationMs,
	localModel,
}: Settings) {
	validateId(runId, "Invalid hunt settings");
	if (
		!Number.isInteger(seed) ||
		seed < 0 ||
		seed > 0xffffffff ||
		!Number.isInteger(rounds) ||
		rounds < 1 ||
		rounds > 1000 ||
		!Number.isInteger(size) ||
		size < 1 ||
		size > 32 ||
		(durationMs !== undefined &&
			(!Number.isSafeInteger(durationMs) ||
				durationMs <= 0 ||
				durationMs > 43200000)) ||
		(localModel !== undefined &&
			(!/^[\w.:-]{1,100}$/.test(localModel) || /cloud/i.test(localModel)))
	)
		throw new Error("Invalid hunt settings");
}

function targets(plan: Plan) {
	return benchmarks.map((contract) => {
		const row = plan.find((item) => item.id.endsWith(`:${contract.name}`));
		if (!row) throw new Error("Missing benchmark target");
		const examples: Contract["examples"] = new Map();
		for (const item of row.cases)
			if (item.oracle === "documented" && item.expected !== null)
				examples.set(item.input, item.expected);
		return {
			contract: { ...contract, examples },
			planned: row.cases.map((item) => item.input),
			prior: new Set<number>(),
		};
	});
}

async function schedule(
	state: ReturnType<typeof ledger>,
	plan: Plan,
	info: RunInfo,
	execute: Execute,
	completed: Completed[],
) {
	const suite = targets(plan);
	const finished = state.saved<{ rounds?: number }>("finished");
	const limit = finished?.rounds ?? info.rounds;
	for (let round = 0; round < limit; round++) {
		for (const [index, { contract, planned, prior }] of suite.entries()) {
			const seed = (info.seed + Math.imul(round, 0x9e3779b1) + index) >>> 0;
			const key = `${round}:${contract.name}`;
			const generated = await state.task(`challenger:${key}`, () =>
				challenge(contract, seed, round, prior, planned, info.size),
			);
			for (const n of generated.batch.inputs) prior.add(n);
			const id = `investigator:${key}`;
			const investigation = await state.task(id, () =>
				investigate(contract, generated.batch, state.replayable(id, execute)),
			);
			completed.push({ ...generated, investigation });
		}
		// Never skip a previously started round when recovering near the cutoff.
		if (
			!finished &&
			info.durationMs &&
			state.active() >= info.durationMs &&
			!state.saved(`challenger:${round + 1}:${suite[0]?.contract.name}`)
		)
			break;
	}
}

export async function hunt(
	options: Settings,
	simulated?: Execute,
	worker?: Worker,
) {
	validate(options);
	const { root, ...settings } = options;
	const snap = adapter.snapshot(repo);
	const files = JSON.parse(snap.input);
	if (
		snap.digest !== nightDepot.digest ||
		files.length !== 1 ||
		files[0].path !== nightDepot.entry ||
		!adapter.identifies(nightDepot.entry)
	)
		throw new Error("Expected the controlled benchmark");
	const image = simulated ? "test-double" : adapter.imageId();
	const source = files[0].source;
	const execute =
		simulated ??
		adapter.executeIsolated(
			adapter.compileIsolated?.(source, image) ?? source,
			image,
		);
	const info: RunInfo = {
		...settings,
		digest: snap.digest,
		image,
		mode: simulated ? "simulation" : "docker",
	};
	const digest = createHash("sha256")
		.update(JSON.stringify(info))
		.digest("hex");
	const store = await openStore(root, {
		mode: info.mode,
		runId: info.runId,
		digest,
		model: info.localModel ?? "omega-policy",
		version: 2,
	});
	try {
		const { dir } = store;
		const state = ledger(store.db, dir);
		const rows: Completed[] = [];
		const planner: PlannerEvent[] = [];
		const publish = (complete: boolean) =>
			report(
				dir,
				info,
				rows,
				state.events(),
				state.counts(),
				planner,
				complete,
				adapter,
			);
		const finished = state.saved("finished");
		if (!finished) {
			const metadata = worker ? { worker } : {};
			if (state.previous.length) {
				const prior = state.previous.findLast((e) => e.task === "hunt")?.worker;
				const recovery = automatic(prior, worker)
					? "automatic"
					: "manual-or-unknown";
				state.record(
					"recovered",
					"hunt",
					`${recovery} restart; reusing committed tasks and calls`,
					undefined,
					undefined,
					{ ...metadata, recovery },
				);
			} else
				state.record(
					"started",
					"hunt",
					`Starting ${info.mode} with seed ${info.seed}`,
					undefined,
					undefined,
					metadata,
				);
		}
		try {
			const plan = await state.task("planning", async () => {
				const output = await run({
					repo,
					adapter,
					root: join(dir, "planning"),
					...(info.localModel ? { localModel: info.localModel } : {}),
					runId: info.runId,
				});
				const metadata = JSON.parse(readRegular(join(output.dir, "plan.json")));
				if (metadata.digest !== snap.digest) throw new Error("Snapshot drift");
				const history: PlannerEvent[] = readRegular(
					join(output.dir, "events.jsonl"),
				)
					.trim()
					.split("\n")
					.map((line) => JSON.parse(line));
				return {
					targets: output.targets,
					history: history.filter(
						(e) => e.node === "scout" || e.node === "architect",
					),
				};
			});
			planner.push(...plan.history);
			await schedule(state, plan.targets, info, execute, rows);
			if (!finished)
				state.record(
					"finished",
					"finished",
					`Committed ${rows.length} batches; ${state.counts().calls} calls`,
					1,
					{ complete: true, rounds: rows.length / benchmarks.length },
				);
		} catch (error) {
			publish(false);
			throw error;
		}
		return publish(true);
	} finally {
		store.close();
	}
}

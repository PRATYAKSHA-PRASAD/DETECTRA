import { parseArgs } from "node:util";
import { runId } from "./paths.ts";

export type Settings = {
	root: string;
	runId: string;
	seed: number;
	rounds: number;
	size: number;
	durationMs?: number;
	localModel?: string;
};

export function validateSettings(settings: Settings) {
	const { seed, rounds, size, durationMs, localModel } = settings;
	runId(settings.runId, "Invalid hunt settings");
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
			(typeof localModel !== "string" ||
				!/^[\w.:-]{1,100}$/.test(localModel) ||
				/cloud/i.test(localModel)))
	)
		throw new Error("Invalid hunt settings");
}

// Both ends of the pipe enforce the fixed shift profile. Never let a payload
// select an output root, change the work cap or supply an arbitrary model.
export function shiftSettings(settings: Settings): Settings {
	validateSettings(settings);
	const { runId, seed, rounds, size, durationMs, localModel } = settings;
	if (
		settings.root !== "runs" ||
		rounds !== 1000 ||
		size !== 16 ||
		durationMs === undefined ||
		durationMs % 60000 !== 0 ||
		(localModel !== undefined && localModel !== process.env.OMEGA_MODEL)
	)
		throw new Error("Invalid shift settings");
	// Keep the historical field order: the scheduler hashes serialized settings.
	return {
		root: "runs",
		runId,
		seed,
		rounds,
		size,
		durationMs,
		...(localModel ? { localModel } : {}),
	};
}

function decimal(value: string) {
	// Only unsigned decimal input. Normalize padding before the IPC boundary.
	if (!/^[0-9]{1,10}$/.test(value)) throw new Error("Invalid hunt number");
	return Number(value);
}

export function huntOptions(args: string[], mode: "hunt" | "shift") {
	const shift = mode === "shift";
	const { values, tokens } = parseArgs({
		args,
		tokens: true,
		options: {
			id: { type: "string" },
			seed: { type: "string", default: "42" },
			rounds: { type: "string" },
			size: { type: "string" },
			minutes: { type: "string" },
			local: { type: "boolean" },
			help: { type: "boolean" },
		},
	});
	const seen = new Set<string>();
	for (const token of tokens) {
		if (token.kind !== "option") continue;
		if (seen.has(token.name)) throw new Error("Duplicate option");
		seen.add(token.name);
	}
	if (
		shift &&
		(!values.id ||
			!values.minutes ||
			values.rounds !== undefined ||
			values.size !== undefined ||
			values.help)
	)
		throw new Error("Invalid shift options");
	if (values.help) return undefined;
	const localModel = values.local ? process.env.OMEGA_MODEL : undefined;
	if (values.local && !localModel) throw new Error("Missing local model");
	const settings = {
		root: "runs",
		runId: values.id ?? "benchmark",
		seed: decimal(values.seed),
		rounds: shift ? 1000 : decimal(values.rounds ?? "2"),
		size: shift ? 16 : decimal(values.size ?? "4"),
		...(values.minutes !== undefined
			? { durationMs: decimal(values.minutes) * 60000 }
			: {}),
		...(localModel ? { localModel } : {}),
	};
	if (shift) return shiftSettings(settings);
	validateSettings(settings);
	return settings;
}

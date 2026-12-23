import { shiftSettings } from "./hunt-options.ts";
import type { Event } from "./ledger.ts";

// A supervisor is one process lifetime, not a property of the run ID. A new
// invocation must never inherit the continuity of a previous supervisor.
export type Worker = {
	session: string;
	parent: number;
	pid: number;
	generation: number;
	previous?: {
		pid: number;
		status: number | null;
		signal: NodeJS.Signals | null;
	};
};

function valid(worker: Worker) {
	return (
		typeof worker.session === "string" &&
		/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(worker.session) &&
		Number.isSafeInteger(worker.parent) &&
		worker.parent > 0 &&
		Number.isSafeInteger(worker.pid) &&
		worker.pid > 0 &&
		Number.isInteger(worker.generation) &&
		worker.generation >= 0 &&
		worker.generation <= 2
	);
}

export function automatic(
	previous: Worker | undefined,
	worker: Worker | undefined,
) {
	if (!previous || !worker?.previous || !valid(previous) || !valid(worker))
		return false;
	const { pid, status, signal } = worker.previous;
	const crashed =
		signal === null
			? Number.isInteger(status) &&
				status !== null &&
				status > 0 &&
				status !== 2
			: status === null &&
				typeof signal === "string" &&
				/^SIG[A-Z]+$/.test(signal) &&
				!["SIGINT", "SIGTERM", "SIGHUP"].includes(signal);
	return (
		crashed &&
		previous.pid === pid &&
		previous.pid !== worker.pid &&
		previous.session === worker.session &&
		previous.parent === worker.parent &&
		previous.generation + 1 === worker.generation
	);
}

export function workerRequest(input: string) {
	const { settings, session, parent, generation, previous } = JSON.parse(input);
	const worker: Worker = { session, parent, generation, pid: process.pid };
	if (
		!valid(worker) ||
		parent !== process.ppid ||
		(generation === 0) !== (previous === undefined)
	)
		throw new Error("Invalid supervisor");
	if (previous !== undefined) {
		const { pid, signal, status } = previous;
		worker.previous = { pid, signal, status };
		if (
			!automatic({ session, parent, generation: generation - 1, pid }, worker)
		)
			throw new Error("Invalid supervisor restart");
	}
	return { settings: shiftSettings(settings), worker };
}

export function continuous(events: Event[]) {
	const first = events[0];
	if (first?.event !== "started" || first.task !== "hunt") return false;
	let worker = first.worker;
	if (worker && (!valid(worker) || worker.generation !== 0 || worker.previous))
		return false;
	let time = Date.parse(first.timestamp);
	for (const event of events) {
		const next = Date.parse(event.timestamp);
		if (
			!Number.isFinite(next) ||
			next < time ||
			!Number.isFinite(event.activeMs) ||
			event.activeMs < 0
		)
			return false;
		time = next;
		if (event.event === "recovered") {
			if (
				event.task !== "hunt" ||
				event.recovery !== "automatic" ||
				!automatic(worker, event.worker)
			)
				return false;
			worker = event.worker;
		}
	}
	return true;
}

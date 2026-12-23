import { closeSync, constants, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Actual, Execute } from "./language.ts";
import { writeArtifact } from "./store.ts";
import type { Worker } from "./supervision.ts";

export type Event = {
	timestamp: string;
	event: string;
	task: string;
	summary: string;
	activeMs: number;
	attempt?: number;
	worker?: Worker;
	recovery?: "automatic" | "manual-or-unknown";
};

// Same exclusive SQLite connection as openStore. The unique task key, not
// JSONL or the existence of a generated file, defines completion.
export function ledger(db: DatabaseSync, dir: string) {
	db.exec(`CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS calls (task TEXT, ordinal INTEGER, name TEXT, input INTEGER, result TEXT NOT NULL, elapsed REAL, PRIMARY KEY(task,ordinal));`);
	const logPath = join(dir, "events.jsonl");
	const events = () =>
		db
			.prepare("SELECT line FROM events ORDER BY seq")
			.all()
			.map((row) => JSON.parse(String(row.line)) as Event);
	const previous = events();
	writeArtifact(
		logPath,
		previous.map((e) => `${JSON.stringify(e)}\n`).join(""),
	);
	let last = performance.now();
	let active = previous.reduce((sum, event) => sum + event.activeMs, 0);
	function record(
		event: string,
		task: string,
		summary: string,
		attempt?: number,
		result?: unknown,
		metadata: Pick<Event, "worker" | "recovery"> = {},
	) {
		const now = performance.now();
		const line = JSON.stringify({
			...metadata,
			timestamp: new Date().toISOString(),
			event,
			task,
			summary,
			activeMs: now - last,
			attempt,
		});
		db.exec("BEGIN");
		try {
			if (result !== undefined)
				db.prepare("INSERT INTO tasks VALUES (?,?)").run(
					task,
					JSON.stringify(result),
				);
			db.prepare("INSERT INTO events(line) VALUES (?)").run(line);
			db.exec("COMMIT");
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
		active += now - last;
		last = now;
		const fd = openSync(
			logPath,
			constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW,
		);
		try {
			writeFileSync(fd, `${line}\n`);
		} finally {
			closeSync(fd);
		}
	}
	function saved<T>(id: string): T | undefined {
		const row = db.prepare("SELECT result FROM tasks WHERE id=?").get(id);
		return row ? JSON.parse(String(row.result)) : undefined;
	}
	async function task<T extends object>(
		id: string,
		work: () => Promise<T>,
	): Promise<T> {
		const cached = saved<T>(id);
		if (cached !== undefined) return cached;
		for (let attempt = 1; ; attempt++) {
			record("started", id, `Started ${id}`, attempt);
			let output: T;
			try {
				output = await work();
			} catch (error) {
				record(
					attempt === 1 ? "retry" : "failed",
					id,
					`Attempt ${attempt} failed for ${id}`,
					attempt,
				);
				if (attempt === 1) continue;
				throw error;
			}
			const batch =
				"batch" in output
					? (output.batch as { seed: number; inputs: number[] })
					: undefined;
			const detail = batch
				? `: seed ${batch.seed}, ${batch.inputs.length} unique inputs`
				: "";
			record("completed", id, `Committed ${id}${detail}`, attempt, output);
			return output;
		}
	}
	// A resumed deterministic tool replays its committed prefix without Docker.
	// The fresh verification has its own ordinal even for an identical input.
	function replayable(id: string, execute: Execute): Execute {
		const prefix = db
			.prepare(
				"SELECT COUNT(*) AS n, MAX(ordinal) AS last FROM calls WHERE task=?",
			)
			.get(id);
		if (prefix?.n && Number(prefix.last) + 1 !== prefix.n)
			throw new Error("Non-contiguous replay journal");
		let ordinal = 0;
		let failed = false;
		const commit: Execute = (name, input) => {
			const index = ordinal;
			const row = db
				.prepare("SELECT * FROM calls WHERE task=? AND ordinal=?")
				.get(id, index);
			if (row) {
				if (row.name !== name || row.input !== input)
					throw new Error("Non-deterministic replay");
				return JSON.parse(String(row.result)) as Actual;
			}
			const start = performance.now();
			const value = execute(name, input);
			db.prepare("INSERT INTO calls VALUES (?,?,?,?,?,?)").run(
				id,
				index,
				name,
				input,
				JSON.stringify(value),
				performance.now() - start,
			);
			return value;
		};
		return (name, input) => {
			if (failed) throw new Error("Attempt already failed");
			try {
				const result = commit(name, input);
				ordinal++;
				return result;
			} catch (error) {
				failed = true;
				throw error;
			}
		};
	}
	function counts() {
		const row = db
			.prepare(
				"SELECT COUNT(*) AS calls, COALESCE(SUM(elapsed),0) AS elapsed FROM calls",
			)
			.get();
		return { calls: Number(row?.calls), executionMs: Number(row?.elapsed) };
	}
	return {
		saved,
		task,
		record,
		events,
		replayable,
		counts,
		previous,
		active: () => active,
	};
}

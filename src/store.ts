import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AgentWorkflowCheckpoint } from "@future-agi/omega-core";
import { SqliteVectorMemoryStore } from "@future-agi/omega-memory";

export function writeArtifact(path: string, text: string) {
	writeFileSync(`${path}.tmp`, text, { mode: 0o600, flush: true });
	renameSync(`${path}.tmp`, path);
}

export type Identity = {
	runId: string;
	mode: "offline" | "local" | "live";
	digest: string;
	model: string;
	version: number;
};

type Entry = {
	event: string;
	summary: string;
	node?: string;
	omegaRunId?: string;
};

export async function openStore(dir: string, identity: Identity) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const path = join(dir, "state.sqlite");
	const db = new DatabaseSync(path);
	try {
		// One file per run. SQLite holds this lock across commits and the OS
		// releases it even on SIGKILL. No stale pid files or manual unlocks.
		db.exec(`PRAGMA locking_mode=EXCLUSIVE;
      BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, line TEXT NOT NULL);
      COMMIT;`);
		const key = JSON.stringify(identity);
		db.prepare("INSERT OR IGNORE INTO identity VALUES (1,?)").run(key);
		if (
			db.prepare("SELECT value FROM identity WHERE id=1").get()?.value !== key
		) {
			throw new Error("Run input changed; restore it or use a new run ID");
		}
		const memory = await SqliteVectorMemoryStore.open(path, { database: db });
		const [record] = await memory.list();
		const checkpoint: AgentWorkflowCheckpoint | undefined = record
			? JSON.parse(record.content)
			: undefined;
		const logPath = join(dir, "events.jsonl");
		async function log(entry: Entry, saved?: AgentWorkflowCheckpoint) {
			const timestamp = new Date().toISOString();
			const line = JSON.stringify({
				timestamp,
				...identity,
				...entry,
				taskId: entry.node
					? `${identity.mode}:${identity.runId}:${entry.node}`
					: undefined,
				checkpointId: saved?.id,
				completed: saved?.completedNodeIds,
				next: saved?.nextNodeIds,
			});
			// Commit the checkpoint and its evidence together. JSONL is an atomic
			// projection of this short workflow's history, rebuilt on every restart.
			db.exec("BEGIN");
			try {
				if (saved)
					await memory.putExact({
						id: "latest",
						scope: "global",
						kind: "working",
						importance: 1,
						tags: ["checkpoint"],
						content: JSON.stringify(saved),
						createdAt: record?.createdAt ?? saved.createdAt,
						updatedAt: timestamp,
					});
				db.prepare("INSERT INTO events(line) VALUES (?)").run(line);
				db.exec("COMMIT");
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
			const lines = db.prepare("SELECT line FROM events ORDER BY seq").all();
			writeArtifact(logPath, `${lines.map((row) => row.line).join("\n")}\n`);
		}
		return { checkpoint, log, close: () => db.close() };
	} catch (error) {
		db.close();
		throw error;
	}
}

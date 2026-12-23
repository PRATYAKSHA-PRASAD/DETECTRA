import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import {
	chmodSync,
	existsSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import { trustedExecutable } from "../src/executables.ts";
import {
	appendEvent,
	readRegular,
	repositoryRoot,
	runDirectory,
	runId,
} from "../src/paths.ts";
import { discover, snapshot } from "../src/repository.ts";
import { type Identity, openStore, writeArtifact } from "../src/store.ts";
import { createRecoveryRoot } from "./recovery-root.ts";

function sandbox(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "detectra-boundary-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

async function refusedWorker(worker: URL, cwd: string, args: string[] = []) {
	const child = fork(worker, args, {
		cwd,
		silent: true,
		timeout: 30000,
		killSignal: "SIGKILL",
	});
	let error = "";
	child.stderr?.on("data", (chunk) => {
		error += chunk;
	});
	assert.deepEqual(await once(child, "close"), [1, null]);
	assert.match(error, /Expected a fresh private recovery directory/);
}

test("neither recovery worker accepts a CLI root, even with valid IPC and cwd", async (t) => {
	const cwd = createRecoveryRoot(t);
	const outside = sandbox(t);
	for (const worker of ["./crash-worker.ts", "./hunt-worker.ts"]) {
		await refusedWorker(new URL(worker, import.meta.url), cwd, [outside]);
	}
	assert.deepEqual(readdirSync(cwd), []);
	assert.deepEqual(readdirSync(outside), []);
});

test("recovery workers reject unrelated, nonprivate and reused directories", async (t) => {
	const worker = new URL("./hunt-worker.ts", import.meta.url);
	const unrelated = sandbox(t);
	await refusedWorker(worker, unrelated);
	assert.deepEqual(readdirSync(unrelated), []);
	const root = createRecoveryRoot(t);
	chmodSync(root, 0o755);
	await refusedWorker(worker, root);
	chmodSync(root, 0o700);
	writeFileSync(join(root, "existing"), "protected");
	await refusedWorker(worker, root);
	assert.deepEqual(readdirSync(root), ["existing"]);
});

const identity: Identity = {
	mode: "offline",
	runId: "ok",
	model: "offline",
	version: 1,
	digest: "test",
};

test("run identity accepts safe ASCII labels and rejects traversal, URI and device aliases before creating files", async (t) => {
	const root = join(sandbox(t), "new");
	for (const id of ["A_b-2", "x".repeat(64)]) assert.equal(runId(id), id);
	for (const id of [
		"",
		".",
		"..",
		"../escape",
		"a/b",
		"a\\b",
		"/temp",
		"file:test?mode=memory",
		":memory:",
		"a%2fb",
		"ok\0x",
		"a\n",
		"x".repeat(65),
		"nul",
		"COM1",
	]) {
		await assert.rejects(
			openStore(root, { ...identity, runId: id }),
			/Invalid run ID/,
		);
	}
	for (const invalid of ["file:db", "../escape", "db?mode=memory", "db#x"])
		assert.throws(() => runDirectory(invalid, "offline", "ok", true));
	assert.throws(() => runDirectory(root, "../bad", "ok", true));
	assert.ok(!existsSync(root));
});

test("database and sidecar symlinks or hardlinks cannot redirect SQLite", async (t) => {
	const root = sandbox(t);
	const dir = runDirectory(root, "offline", "ok", true);
	const other = join(dir, "other");
	writeFileSync(other, "unchanged");
	for (const name of [
		"state.sqlite",
		"state.sqlite-wal",
		"state.sqlite-shm",
		"state.sqlite-journal",
	]) {
		const path = join(dir, name);
		for (const link of [symlinkSync, linkSync]) {
			try {
				link(other, path);
			} catch (error) {
				if (
					link !== linkSync ||
					(error as NodeJS.ErrnoException).code !== "EXDEV"
				)
					throw error;
				t.diagnostic(
					"Filesystem prohibits hard links; symlink assertions still exercised",
				);
				break;
			}
			await assert.rejects(openStore(root, identity), /Unsafe linked/);
			rmSync(path);
		}
	}
	const store = await openStore(root, identity);
	store.close();
	assert.equal(statSync(join(dir, "state.sqlite")).mode & 0o777, 0o600);
	assert.equal(readFileSync(other, "utf8"), "unchanged");
});

test("reject linked ancestors, dangling links and redirected artifacts; never follow predictable temp files", async (t) => {
	const root = sandbox(t);
	const outside = sandbox(t);
	symlinkSync(outside, join(root, "offline"));
	await assert.rejects(openStore(root, identity), /Unsafe directory/);
	assert.ok(!existsSync(join(outside, "ok")));
	const path = join(root, "plan.json");
	const victim = join(outside, "protected");
	symlinkSync(victim, path);
	assert.throws(() => readRegular(path));
	assert.throws(() => writeArtifact(path, "bad"));
	rmSync(path);
	symlinkSync(victim, `${path}.tmp`);
	writeArtifact(path, "ok");
	assert.equal(readRegular(path), "ok");
	assert.ok(!existsSync(victim));
});

test("source roots require a bounded canonical location; external access is explicit", (t) => {
	const outside = sandbox(t);
	const allowed = join(outside, "allowed");
	const sibling = join(outside, "allowed-other");
	mkdirSync(allowed);
	mkdirSync(sibling);
	symlinkSync(sibling, join(allowed, "link"));
	const old = process.env.DETECTRA_REPO_ROOT;
	t.after(() => {
		if (old === undefined) delete process.env.DETECTRA_REPO_ROOT;
		else process.env.DETECTRA_REPO_ROOT = old;
	});
	process.env.DETECTRA_REPO_ROOT = allowed;
	assert.equal(
		repositoryRoot("examples/night_depot"),
		resolve("examples/night_depot"),
	);
	assert.equal(repositoryRoot(allowed), allowed);
	for (const path of [
		outside,
		sibling,
		join(allowed, "link"),
		"../",
		"examples/../src",
	])
		assert.throws(() => repositoryRoot(path));
});

test("SQLite opens only the literal canonical file, including spaces and percent escapes", async (t) => {
	const root = join(sandbox(t), "data %2F %3Fmode=memory");
	const store = await openStore(root, identity);
	const file = join(root, "offline", "ok", "state.sqlite");
	try {
		assert.equal(store.db.location(), file);
		await store.log({ event: "started", summary: "persisted" });
	} finally {
		store.close();
	}
	const reopened = await openStore(root, identity);
	try {
		assert.equal(
			reopened.db.prepare("SELECT count(*) AS n FROM events").get()?.n,
			1,
		);
	} finally {
		reopened.close();
	}
	chmodSync(file, 0o666);
	await assert.rejects(openStore(root, identity), /permissions/);
});

test("refuse writable parents before creating children and restrict artifact destinations", async (t) => {
	const root = sandbox(t);
	chmodSync(root, 0o777);
	await assert.rejects(openStore(root, identity), /permissions/);
	assert.ok(!existsSync(join(root, "offline")));
	chmodSync(root, 0o700);
	for (const name of [
		"state.sqlite",
		"other.json",
		"test_bad.py",
		"missing/../plan.json",
	]) {
		assert.throws(() => writeArtifact(`${root}/${name}`, "bad"));
	}
	const outside = sandbox(t);
	symlinkSync(outside, join(root, "regressions"));
	assert.throws(() =>
		writeArtifact(join(root, "regressions/test_x.py"), "bad"),
	);
	assert.ok(!existsSync(join(outside, "test_x.py")));
});

test("a linked source or swapped log cannot read or append to another file", (t) => {
	const root = sandbox(t);
	const victim = join(root, "victim");
	writeFileSync(victim, "unchanged");
	const log = join(root, "events.jsonl");
	writeArtifact(log, "");
	appendEvent(root, "event");
	assert.equal(readRegular(log), "event\n");
	rmSync(log);
	symlinkSync(victim, log);
	assert.throws(() => appendEvent(root, "bad"), /linked/);
	rmSync(log);
	linkSync(victim, log);
	assert.throws(() => appendEvent(root, "bad"), /linked/);
	assert.throws(() => writeArtifact(log, "bad"), /linked/);
	linkSync(victim, join(root, "source.py"));
	assert.throws(() => snapshot(root), /linked/);
	assert.equal(readFileSync(victim, "utf8"), "unchanged");
});

test("reject parent segments before normalization, noncanonical grants and linked source ancestors", (t) => {
	const root = sandbox(t);
	const repo = join(root, "repo");
	mkdirSync(repo);
	const alias = join(root, "alias");
	symlinkSync(repo, alias);
	assert.throws(() => snapshot(`${repo}/../repo`), /directory/);
	assert.throws(() => snapshot(alias), /directory/);
	const old = process.env.DETECTRA_REPO_ROOT;
	t.after(() => {
		if (old === undefined) delete process.env.DETECTRA_REPO_ROOT;
		else process.env.DETECTRA_REPO_ROOT = old;
	});
	for (const grant of ["/", `${repo}/..`, alias]) {
		process.env.DETECTRA_REPO_ROOT = grant;
		assert.throws(() => repositoryRoot(repo));
	}
	process.env.DETECTRA_REPO_ROOT = repo;
	assert.throws(() => repositoryRoot(`${repo}\\..\\elsewhere`));
	assert.equal(snapshot(repositoryRoot(repo)).count, 0);
});

test("PATH cannot substitute Node, the parser or the Omega executable", (t) => {
	const root = sandbox(t);
	const old = process.env.PATH;
	t.after(() => {
		if (old === undefined) delete process.env.PATH;
		else process.env.PATH = old;
	});
	for (const name of ["node", "python3", "omega", "docker"])
		writeFileSync(join(root, name), "not a binary", { mode: 0o700 });
	process.env.PATH = root;
	assert.equal(trustedExecutable("node"), process.execPath);
	assert.ok(isAbsolute(trustedExecutable("python3")));
	assert.equal(discover(snapshot("examples/night_depot").input).length, 2);
	for (const name of ["omega", "docker"] as const) {
		try {
			assert.ok(!trustedExecutable(name).startsWith(root));
		} catch (error) {
			assert.match(String(error), /Missing trusted/);
		}
	}
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test("CLI defaults to offline, reuses a completed run and refuses ambiguous modes", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "detectra-cli-test-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const cli = (...args: string[]) =>
		spawnSync(
			process.execPath,
			[
				resolve("src/cli.ts"),
				"--repo",
				resolve("examples/night_depot"),
				...args,
			],
			{
				cwd,
				encoding: "utf8",
				timeout: 60000,
				env: {
					PATH: process.env.PATH,
					HOME: cwd,
					NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
				},
			},
		);
	const first = cli();
	assert.equal(first.status, 0, first.stderr);
	assert.match(first.stdout, /offline deterministic/);
	assert.match(first.stdout, /12 documented/);
	assert.equal(cli().status, 0);
	const events = readFileSync(
		join(cwd, "runs/offline/night-depot/events.jsonl"),
		"utf8",
	);
	assert.match(events, /"event":"reused"/);
	const missing = cli("--local");
	assert.equal(missing.status, 1);
	assert.match(missing.stderr, /OMEGA_MODEL/);
	assert.equal(cli("--id", "../escape").status, 1);
	assert.equal(cli("--help").status, 0);
});

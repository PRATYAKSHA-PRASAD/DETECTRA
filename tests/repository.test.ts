import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { analysis, classify, plan, propose } from "../src/planning.ts";
import { discover, snapshot } from "../src/repository.ts";

const fixture = "examples/night_depot";

test("static discovery keeps only supported functions without running top-level code", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "detectra-ast-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const marker = join(dir, "executed");
	mkdirSync(join(dir, "src"));
	const file = join(dir, "src", "billing.py");
	writeFileSync(
		file,
		`open(${JSON.stringify(marker)}, 'w').close()

def amount(x: int) -> int:
    """Price in cents.\n    0 -> 0"""
    return x

def _private(x: int) -> int: """internal"""
async def pending(x: int) -> int: """async"""
@unknown
def wrapped(x: int) -> int: """decorated"""
def defaulted(x: int = 0) -> int: """default"""
def stream(x: int) -> int:
    """generator"""
    yield x
class Example:
    def method(x: int) -> int: """method"""
`,
	);
	symlinkSync(file, join(dir, "link.py"));
	writeFileSync(join(dir, ".hidden.py"), "invalid syntax");
	const files = snapshot(dir);
	assert.equal(files.count, 1);
	const targets = discover(files.input);
	assert.deepEqual(
		targets.map((target) => target.id),
		["src/billing.py:3:amount"],
	);
	assert.equal(existsSync(marker), false);
	assert.throws(() => snapshot(join(dir, "link.py")), /directory/);
	writeFileSync(file, "x".repeat(1024 * 1024 + 1));
	assert.throws(() => snapshot(dir), /exceeds/);
});

test("invalid syntax, empty repositories and conflicting oracles fail closed", () => {
	assert.throws(() => discover("[]"), /supported/);
	for (const source of [
		"def ???",
		'def f(x:int)->int:\n    """Doc\n    1 -> 1\n    1 -> 0"""',
	]) {
		assert.throws(
			() => discover(JSON.stringify([{ path: "bad.py", source }])),
			/Discovery failed/,
		);
	}
});

test("plans preserve all documented oracles, not guesses or duplicate probes", () => {
	const targets = discover(snapshot(fixture).input);
	assert.deepEqual(targets.map(classify), ["rounding", "periodicity"]);
	const contracts = analysis(targets, JSON.stringify(targets.map(classify)));
	const rows = plan(contracts, JSON.stringify(contracts.map(propose)));
	assert.equal(
		rows
			.flatMap((row) => row.cases)
			.filter((item) => item.oracle === "documented").length,
		12,
	);
	const cases = rows[0]?.cases;
	assert.ok(cases);
	assert.equal(cases.find((item) => item.input === 6)?.expected, 1);
	assert.equal(cases.find((item) => item.input === -1)?.expected, "ValueError");
	assert.equal(cases.find((item) => item.input === 5)?.expected, null);
	assert.equal(new Set(cases.map((item) => item.input)).size, cases.length);
	assert.throws(() => analysis(targets, '["rounding","unknown"]'));
	for (const malformed of [
		null,
		"[]",
		"[[],[0]]",
		"[[1.5],[1]]",
		'[["5"],[1]]',
		"not JSON",
	]) {
		assert.throws(() => plan(contracts, malformed));
	}
});

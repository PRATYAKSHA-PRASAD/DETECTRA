import assert from "node:assert/strict";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { review } from "../src/review.ts";
import { candidate, propose } from "../src/review-candidate.ts";
import { latestAnalysis, sonarPassed } from "../src/review-gate.ts";

const choices = {
	cartons_faulty: "ceiling_division",
	postage_faulty: "inclusive_base",
	checkout_faulty: "inclusive_discount",
};
const head = "a".repeat(40);
const latest = { key: "analysis", revision: head };
const rating = {
	metricKey: "new_security_rating",
	status: "OK",
	actualValue: "1.0",
};
const snapshot = {
	project: "PRATYAKSHA-PRASAD_DETECTRA",
	branch: "main",
	search: { paging: { pageIndex: 1 }, analyses: [latest] },
	analysisId: latest.key,
	gate: { projectStatus: { status: "OK", conditions: [rating] } },
};

function workspace(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "detectra-review-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return {
		root,
		ask: async (_text: string): Promise<string> =>
			assert.fail("unexpected Tirion"),
		isolate: () => assert.fail("unexpected Docker"),
		analysis: async () => assert.fail("unexpected network"),
		git: () => assert.fail("unexpected Git"),
	};
}

test("only explicit proposal asks once, returns choices and never replaces a candidate", async (t) => {
	const io = workspace(t);
	const file = join(io.root, candidate);
	assert.ok((await review([], io)).usage);
	for (const args of [
		["--propose=true"],
		["--propose", "--verify"],
		["--gate", "unexpected.json"],
		["--gate", "--propose"],
	])
		await assert.rejects(review(args, io));
	assert.ok(!existsSync(file));
	const ask = t.mock.fn(async (text: string) => {
		const cases = JSON.parse(text.slice(text.indexOf("\n")));
		for (const [name, input, observed, expected] of [
			["cartons_faulty", 12, 2, 1],
			["postage_faulty", 500, 425, 350],
			["checkout_faulty", 5000, 5000, 4500],
		] as const) {
			const item = cases.find((row: { name: string }) => row.name === name);
			assert.ok(item.contract && item.options.includes(choices[name]));
			assert.deepEqual(
				[item.input, item.observed, item.expected],
				[input, observed, expected],
			);
		}
		return JSON.stringify(choices);
	});
	const { proposal } = await review(["--propose"], { ...io, ask });
	assert.equal(proposal?.agent, "proposer");
	assert.deepEqual(proposal?.choices, choices);
	const source = readFileSync(file, "utf8");
	assert.match(source, /return \(items \+ 11\) \/\/ 12/);
	assert.match(source, /grams <= 500/);
	assert.match(source, /cents >= 5000/);
	await assert.rejects(review(["--propose"], { ...io, ask }));
	assert.equal(ask.mock.callCount(), 1);
	assert.equal(readFileSync(file, "utf8"), source);
});

test("reject code, partial or extra choices, unsafe paths and a competing writer", async (t) => {
	const { root } = workspace(t);
	const file = join(root, candidate);
	for (const reply of [
		"not JSON",
		"null",
		"[]",
		'{"cartons_faulty":"ceiling_division"}',
		JSON.stringify({ ...choices, code: "pass" }),
		JSON.stringify({ ...choices, checkout_faulty: "import os" }),
		JSON.stringify({ ...choices, postage_faulty: "constructor" }),
	]) {
		await assert.rejects(propose(root, async () => reply));
		assert.ok(!existsSync(file));
	}
	await assert.rejects(
		propose(root, async () => {
			writeFileSync(file, "winner");
			return JSON.stringify(choices);
		}),
	);
	assert.equal(readFileSync(file, "utf8"), "winner");
	const other = workspace(t);
	symlinkSync(root, join(other.root, "examples"));
	await assert.rejects(
		propose(other.root, async () => JSON.stringify(choices)),
	);
});

test("Verifier uses disk bytes and nine independent checks; Gatekeeper binds them to clean main", async (t) => {
	const io = workspace(t);
	const file = join(io.root, candidate);
	const source = "# actual on-disk candidate, not a regenerated proposal\n";
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, source);
	let unavailable = false;
	const calls: string[] = [];
	let fail = false;
	const isolate = (bytes: string, image: string) => {
		assert.equal(bytes, source);
		assert.match(image, /^sha256:[a-f0-9]{64}$/);
		return (name: string, n: number) => {
			calls.push(`${name}:${n}`);
			if (fail && n === 501) return { kind: "timeout" as const };
			const value = new Map([
				[11, 1],
				[12, 1],
				[13, 2],
				[499, 350],
				[500, 350],
				[501, 425],
				[4999, 4999],
				[5000, 4500],
				[5001, 4501],
			]).get(n);
			assert.notEqual(value, undefined);
			return { kind: "value" as const, value: value ?? -1 };
		};
	};
	const verified = await review(["--verify"], { ...io, isolate });
	assert.equal(verified.verification?.passed, true);
	assert.deepEqual(calls, [
		"cartons_faulty:11",
		"cartons_faulty:12",
		"cartons_faulty:13",
		"postage_faulty:499",
		"postage_faulty:500",
		"postage_faulty:501",
		"checkout_faulty:4999",
		"checkout_faulty:5000",
		"checkout_faulty:5001",
	]);
	const gitAnswers = {
		"rev-parse": head,
		branch: "main\n",
		status: "",
		"cat-file": source,
	};
	const gate = (changes: Partial<typeof gitAnswers> = {}) =>
		review(["--gate"], {
			...io,
			analysis: async () => {
				if (unavailable) throw new Error("offline");
				return { ...snapshot, revision: head };
			},
			isolate,
			git: (command: string) =>
				({ ...gitAnswers, ...changes })[command as keyof typeof gitAnswers],
		});
	const result = await gate();
	assert.equal(result.verification?.agent, "verifier");
	assert.equal(result.gate?.agent, "gatekeeper");
	assert.equal(result.gate?.decision, "HUMAN_REVIEW");
	for (const changed of [
		{ status: "?? untracked" },
		{ branch: "other\n" },
		{ "cat-file": "different" },
		{ "rev-parse": "b".repeat(40) },
	])
		assert.equal((await gate(changed)).gate?.decision, "HOLD");
	fail = true;
	assert.equal((await gate()).gate?.decision, "HOLD");
	unavailable = true;
	await assert.rejects(gate());
});

test("Sonar needs the newest matching analysis, OK gate and unambiguous new security A", () => {
	assert.ok(sonarPassed(snapshot, head));
	assert.ok(!sonarPassed(snapshot, "b".repeat(40)));
	for (const change of [
		{ project: "another" },
		{ branch: "feature" },
		{ analysisId: "stale" },
		{ gate: null },
		{ search: { ...snapshot.search, paging: { pageIndex: 2 } } },
		{
			search: {
				...snapshot.search,
				analyses: [{ ...latest, revision: "stale" }, latest],
			},
		},
	])
		assert.ok(!sonarPassed({ ...snapshot, ...change }, head));
	for (const change of [
		{ status: "ERROR" },
		{ conditions: [] },
		{ ignoredConditions: true },
		{ conditions: [rating, rating] },
		{ conditions: [null] },
		{ conditions: [{ ...rating, status: "ERROR" }] },
		{ conditions: [{ ...rating, actualValue: "3" }] },
		{ conditions: [{ ...rating, metricKey: "security_rating" }] },
	])
		assert.ok(
			!sonarPassed(
				{
					...snapshot,
					gate: {
						projectStatus: { ...snapshot.gate.projectStatus, ...change },
					},
				},
				head,
			),
		);
});

test("live lookup requests the gate for the returned analysis and refuses malformed IDs", async () => {
	const calls: string[] = [];
	const state = await latestAnalysis(async (url) => {
		calls.push(url.href);
		return calls.length === 1 ? snapshot.search : snapshot.gate;
	});
	assert.equal(calls.length, 2);
	assert.equal(new URL(calls[0] ?? "").searchParams.get("branch"), "main");
	assert.equal(
		calls[1],
		"https://sonarcloud.io/api/qualitygates/project_status?analysisId=analysis",
	);
	assert.ok(sonarPassed(state, head));
	await assert.rejects(
		latestAnalysis(async () => ({
			analyses: [{ key: "bad&id", revision: head }],
		})),
	);
	await assert.rejects(latestAnalysis(async () => ({ analyses: [] })));
});

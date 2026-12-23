import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
	decodeGit,
	reviewChange,
	snapshot,
	supportedPath,
} from "../src/change.ts";
import { reviewPatch } from "../src/change-review.ts";

const base = "a".repeat(40);
const head = "b".repeat(40);
const patch = "diff --git a/n b/n\n--- a/n\n+++ b/n\n@@ -1 +1 @@\n-old\n+new\n";
const sha256 = createHash("sha256").update(patch).digest("hex");
const ok = { head, sha256, decision: "PASS", reason: "Checked both lines" };
const view = () => ({ base, head, patch });

test("Omega sends the full committed patch to Tirion once and binds its answer", async () => {
	let calls = 0;
	const out = await reviewChange(view, async (prompt) => {
		calls++;
		assert.ok(prompt.endsWith(patch));
		assert.ok(prompt.includes(head) && prompt.includes(sha256));
		return JSON.stringify(ok);
	});
	assert.equal(calls, 1);
	assert.equal(out.decision, "PASS");
	assert.equal(out.base, base);
	assert.ok(out.omegaRunId);
});

test("missing, stale, malformed or vetoed replies hold the change", async () => {
	for (const answer of [
		null,
		[],
		{ ...ok, extra: true },
		{ ...ok, head: base },
		{ ...ok, sha256: "other" },
		{ ...ok, decision: "HOLD" },
		{ ...ok, decision: "OK" },
		{ ...ok, reason: " " },
		{ ...ok, reason: "x\nx" },
		{ ...ok, reason: "text\u202e" },
		{ ...ok, reason: "x".repeat(241) },
	]) {
		assert.equal(
			(await reviewPatch(patch, head, async () => JSON.stringify(answer)))
				.decision,
			"HOLD",
		);
	}
	assert.equal(
		(
			await reviewPatch(patch, head, async () => {
				throw Error("unavailable");
			})
		).decision,
		"HOLD",
	);
	assert.equal(
		(await reviewPatch(patch, head, async () => "not JSON")).decision,
		"HOLD",
	);
});

test("reject changes that cannot be fully reviewed", async () => {
	for (const body of [
		"",
		"nonsense",
		patch + "x".repeat(48001),
		patch + "\0",
		patch + "GIT binary patch\n",
		patch + "\ud800",
	]) {
		await assert.rejects(reviewPatch(body, head, async () => ""));
	}
	await assert.rejects(reviewPatch(patch, "bad", async () => ""));
	let calls = 0;
	await assert.rejects(
		reviewChange(
			() => ({ ...view(), patch: calls++ ? patch + "+extra\n" : patch }),
			async () => JSON.stringify(ok),
		),
		/Revision changed/,
	);
});

test("only a clean branch with current main as ancestor has a review snapshot", () => {
	const read = (cmd: string, arg?: string, ref?: string) => {
		if (arg === "--name-only") return "src/feature.ts\0";
		if (arg === "--raw") return ":100644 100644 123abcd 123abce M\\tfile";
		if (cmd === "status") return "";
		if (arg === "--show-prefix") return "\n";
		if (cmd === "rev-parse") {
			assert.equal(arg, "--verify");
			if (ref === "refs/detectra/review") return head;
			if (ref === "HEAD") return base;
			assert.equal(ref, "refs/remotes/origin/main");
			return base;
		}
		if (cmd === "merge-base") return base;
		return patch;
	};
	assert.deepEqual(snapshot(read), view());
	assert.throws(() => snapshot(() => "src/\n"), /repository root/);
	assert.throws(
		() =>
			snapshot((cmd, arg, ref) =>
				ref === "HEAD" ? head : read(cmd, arg, ref),
			),
		/trusted main/,
	);
	assert.throws(
		() =>
			snapshot((cmd, arg, ref) =>
				arg === "--raw"
					? ":160000 160000 123abcd 123abce M\\tsubmodule"
					: read(cmd, arg, ref),
			),
		/regular text files/,
	);
	assert.throws(() => snapshot(() => " M file"));
	assert.throws(() =>
		snapshot((cmd, arg, ref) =>
			cmd === "merge-base" ? head : read(cmd, arg, ref),
		),
	);
});

test("a later PASS cannot overwrite a HOLD, even with escaped field names", async () => {
	for (const k of ["decision", "decis\\u0069on"]) {
		const duplicate = '{"' + k + '":"HOLD",' + JSON.stringify(ok).slice(1);
		assert.equal(
			(await reviewPatch(patch, head, async () => duplicate)).decision,
			"HOLD",
		);
	}
	const clean = JSON.stringify({
		...ok,
		reason: 'Checked: "edge" and \\\\ path',
	});
	assert.equal(
		(await reviewPatch(patch, head, async () => clean)).decision,
		"PASS",
	);
});

test("mixed metadata, gitlinks, symlinks and LFS pointers never reach the model", async () => {
	for (const extra of [
		"diff --git a/x b/x\nold mode 100644\nnew mode 100755\n",
		"diff --git a/x b/x\nnew file mode 160000\n@@ -0,0 +1 @@\n+Subproject commit a\n",
		"diff --git a/x b/x\nindex a..b 120000\n@@ -1 +1 @@\n+target\n",
		"+version https://git-lfs.github.com/spec/v1\n",
		" version https://git-lfs.github.com/spec/v1\n-oid sha256:a\n+oid sha256:b\n",
		"+ \t version  https://git-lfs.github.com/spec/v1\n",
		"-   oid\tsha256:abc\n",
		"+  size 125\n",
		"+oid sha256:c\n",
	]) {
		await assert.rejects(
			reviewPatch(patch + extra, head, async () => {
				throw Error("Unexpected call");
			}),
			/Expected a nonempty unified Git patch/,
		);
	}
});

test("only explicit reviewable project files can change", () => {
	for (const name of [
		".gitattributes",
		"src/.gitattributes",
		"src/.hidden/file.ts",
		"docs/../secret.txt",
		"docs/a.bin",
		"src/a.ts\\n",
		"outside/a.py",
	])
		assert.equal(supportedPath(name), false);
	for (const name of [
		"README.md",
		"src/change.ts",
		"docs/CHANGE_REVIEW.md",
		".github/workflows/check.yml",
	])
		assert.ok(supportedPath(name));
});

test("Git decoding preserves leading BOM and rejects invalid UTF-8", () => {
	const path = "\uFEFFsrc/change.ts";
	assert.equal(decodeGit(Buffer.from(path)), path);
	assert.equal(supportedPath(decodeGit(Buffer.from(path))), false);
	assert.throws(() => decodeGit(Uint8Array.of(255)));
});

test("preview and model both refuse hidden formatting", async () => {
	for (const control of [
		"\u202e",
		"\u2066",
		"\u200b",
		"\u001b",
		"\r",
		"\u2028",
	]) {
		const unsafe = patch + control;
		let called = false;
		await assert.rejects(
			reviewPatch(unsafe, head, async () => {
				called = true;
				return "";
			}),
			/Hidden patch characters/,
		);
		assert.equal(called, false);
		let i = 0;
		const replies = [
			"\n",
			"",
			base,
			base,
			head,
			base,
			"src/change.ts\0",
			":100644 100644 abc def M\tsrc/change.ts\n",
			unsafe,
		];
		assert.throws(
			() => snapshot(() => replies[i++] ?? ""),
			/Hidden patch characters/,
		);
	}
});

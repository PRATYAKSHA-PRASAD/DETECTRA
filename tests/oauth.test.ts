import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, fixtureDigest, hasOAuth } from "../src/oauth.ts";
import { snapshot } from "../src/repository.ts";
import { run } from "../src/workflow.ts";

test("only configured OpenAI OAuth qualifies, not an API key or other vendor", () => {
	const vendor = { vendor: "openai", configured: true, authMode: "oauth" };
	assert.equal(hasOAuth({ vendors: [vendor] }), true);
	for (const entry of [
		null,
		{ ...vendor, configured: false },
		{ ...vendor, authMode: "apiKey" },
		{ ...vendor, vendor: "other" },
	]) {
		assert.equal(hasOAuth({ vendors: [entry] }), false);
	}
});

test("only one complete tool-free turn can supply an agent answer", () => {
	const turn = {
		content: "[1]",
		runId: "test",
		toolCalls: [],
		toolResults: [],
	};
	const line = JSON.stringify(turn);
	assert.equal(answer(`{}\n${line}`), "[1]");
	for (const change of [
		{ interrupted: true },
		{ toolCalls: [{}] },
		{ runId: null },
		{ outputTruncation: {} },
	]) {
		assert.throws(() => answer(JSON.stringify({ ...turn, ...change })));
	}
	assert.throws(() => answer(`${line}\n${line}`));
	assert.throws(() => answer("not JSON"));
});

test("live mode rejects any input other than the pinned original fixture before connecting", async () => {
	assert.equal(snapshot("examples/night_depot").digest, fixtureDigest);
	await assert.rejects(
		run({ repo: "src", live: true, runId: "denied", root: "unused" }),
		/original Night Depot/,
	);
});

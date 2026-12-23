import assert from "node:assert/strict";
import { test } from "node:test";
import {
	dockerArgs,
	dockerExecutor,
	imageId,
	parseOutcome,
} from "../src/docker.ts";

test("execution policy has no mounts, network, root, privilege or implicit pulls", () => {
	const args = dockerArgs("image", "worker");
	for (const flag of [
		"--read-only",
		"--user=65534:65534",
		"--pull=never",
		"--network=none",
		"--cap-drop=ALL",
		"--security-opt=no-new-privileges:true",
		"--pids-limit=16",
		"--memory=96m",
		"--cpus=0.5",
		"--log-driver=none",
	])
		assert.ok(args.includes(flag));
	assert.doesNotMatch(
		args.join(" "),
		/--mount|--volume|docker\.sock|--privileged| -v /,
	);
	assert.throws(() => dockerExecutor("", "mutable-tag"));
});

test("reject malformed lab output instead of inferring an outcome", () => {
	for (const raw of [
		"",
		"null",
		'{"kind":"value","value":false}',
		'{"kind":"exception","name":"bad name"}',
		"{}",
	])
		assert.throws(() => parseOutcome(raw));
	for (const result of [
		{ kind: "exception", name: "ValueError" },
		{ kind: "timeout" },
		{ kind: "unsupported" },
		{ kind: "value", value: 0 },
	])
		assert.deepEqual(parseOutcome(JSON.stringify(result)), result);
});

test("Docker: non-root, read-only, output suppression, exceptions and timeout", {
	skip: process.env.DETECTRA_DOCKER_TEST !== "1",
}, () => {
	const execute = dockerExecutor(
		`import os

def inspect(x):
    print('x'*100000)
    if x == 1: open('/tmp/test','w')
    if x == 2:
        while True: pass
    return os.getuid()
`,
		imageId(),
	);
	assert.deepEqual(execute("inspect", 0), { kind: "value", value: 65534 });
	assert.equal(execute("inspect", 1).kind, "exception");
	assert.equal(execute("inspect", 2).kind, "timeout");
});

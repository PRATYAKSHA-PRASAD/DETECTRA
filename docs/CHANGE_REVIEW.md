# How a change gets reviewed

The nightly benchmark ends with a report. The [bounded repair experiment](REVIEW.md) and the pull request workflow below are separate developer actions. No code is merged by the agents.

## Before review

Use a dedicated trusted Linux clone of main with Node 22.24.0, dependencies from the trusted lockfile and an authenticated Tirion CLI. Fetch the pull request as Git data only. Never check out its branch, run its scripts or install its dependencies in the trusted clone. Inspect the diff for private data first. Tirion receives the full text diff. Replace 1 with the pull request number.

```bash
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main
git merge --ff-only refs/remotes/origin/main
git fetch --no-tags origin +refs/pull/1/head:refs/detectra/review
```

Follow the required publication sequence below, starting with pending before any review. Check that both refs match the full base and head IDs shown by GitHub. Run each command individually and stop on any error. Keep the checkout, refs, dependencies and Git configuration unchanged throughout review. Inspect the exact JSON-escaped patch locally with the same trusted snapshot function.

```bash
node --input-type=module -e 'import {snapshot} from "./src/change.ts"; process.stdout.write(JSON.stringify(snapshot()))'
```

Only after confirming the entire diff is public and safe to transmit, run `node src/change.ts` from this same trusted main checkout. Verify the base and head again on GitHub before reporting any result. The initial rollout uses a separately inspected bootstrap copy of the reviewer because earlier main lacks this command. Changes to the reviewer after rollout are reviewed by the version already on main.

## What is checked

1. The [change reviewer](../src/change.ts) checks for a clean checkout and current main ancestry. It captures the entire committed diff, including tests and documentation. Empty, binary, oversized, submodule, symlink and metadata-only patches are outside this workflow. Keep changes below 48,000 UTF-8 bytes.
2. An Omega worker calls Tirion once in ask mode. [Tirion’s review](../src/change-review.ts) must name the head SHA and SHA-256 of the diff, return a decision and give a reason. Malformed replies, errors and changed snapshots block approval. The headless invocation denies all tools with a literal wildcard argument, disables subagents and memory auto-save, and requires shell sandboxing. Use a trusted Tirion installation without hooks or plugins. The model can still be misled by patch text. Always inspect the reasoning yourself.
3. The maintainer checks the local Omega run ID, decision, base and head against the open pull request. Publish a status only for that reviewed head. If the result is HOLD, address the feedback on the branch and repeat. A new commit needs a new status.
4. The main branch rules require a pull request, an up-to-date branch, `detectra/omega-tirion`, `Detectra tests` and `SonarCloud Code Analysis`. Check the actual GitHub merge box for enforcement. The Actions runner gets read-only repository access and no Tirion credentials.

### Required publication sequence

Use exactly Node 22.24.0 for this command. An empty output is a HOLD even if the process exits successfully. Never infer PASS from exit status. The reviewer is local. A trusted maintainer publishes statuses from a separate authenticated shell. This is a maintainer attestation, not an independently signed statement by Tirion. Repository writers with status permission and administrators who can edit branch rules are trusted. Never give the model credentials or run candidate code in this shell.

- Use a single publisher. Serialize reviews for the same commit. First read the open PR's base and head directly from GitHub. Before **every** run, including retries on the same head, post `pending` under `detectra/omega-tirion` for that full head SHA. Confirm the latest status is pending before starting. This replaces any earlier success. If publishing fails, stop and do not merge.
- Run the preview and review above. On any HOLD, exception, interrupted run, mismatch, timeout or invalid reply, publish `failure` in the same context on the original head. If publication fails, keep pending and retry the failure update before proceeding. A previous PASS must never stand for a rejected revision.
- For PASS, inspect the reason and verify the local SHA-256 against the preview's decoded patch bytes, the run ID and the exact GitHub base and head again. Publish `success` only for that matching head. Include the Omega run ID in the status description. Recheck the latest status after publication.
- Use the [GitHub commit status API](https://docs.github.com/en/rest/commits/statuses#create-a-commit-status) with the same target and context for all transitions. Never merge if a result is missing or the refs moved. Refresh and review again on a changed head. The merge must specify the reviewed head SHA and obey the branch protections.

The local workflow does not publish, merge or change repository settings. After merge, [Gatekeeper](REVIEW.md) separately checks the latest main analysis against a clean checkout and the verified Python copy. That decision remains advisory. Earlier commits predate the pull request workflow.

## Development evidence

Omega author run `run_d6f56be2-0c06-490f-a640-85cf97de4bd9` requested the initial patch review function from Tirion. Codex adapted the validation, integrated the worker and added the regression tests. See [the tests](../tests/change.test.ts) for simulated HOLD and stale-response cases. They do not consume model quota.

## The first live hold

In [PR #1](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/pull/1), Omega run `run_11df2d61-0bc1-4907-9d6a-954bd12501cc` routed `f3fe8f8` to Tirion. It rejected a possible duplicate decision field. A second Omega author turn (`run_0e41f2ed-a945-4c46-9b58-9171a13f705f`) asked Tirion for the correction. A regression test now covers both ordinary and escaped duplicate keys. The first hosted test run also exposed an unsafe Node installation path. CI now copies the setup action’s binary into a private folder without relaxing the executable checks.

The next review of `a61ef37` flagged ambiguity between branch and tag names. The worker now resolves `refs/remotes/origin/main` explicitly and compares the actual commit IDs.

Tirion held `b452c0f` because a submodule reference would show only a commit ID. The worker now checks Git file modes and rejects links and non-text changes before asking for approval.

The follow-up review of `ff99007` caught the case where an existing Git LFS pointer changes but its header stays the same. The checks cover context and object ID lines as well. External file contents are outside this text-only review.

The review of `b25602c` identified changes to Git attributes as another source of hidden content. Only the explicit project text paths in `supportedPath` are accepted. A change to Git attributes, hidden files or unknown paths cannot receive a PASS through this reviewer.

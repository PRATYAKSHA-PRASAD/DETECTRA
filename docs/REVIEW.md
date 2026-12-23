# After the shift · an independent repair check

**A developer starts this follow-up.** The original six-hour job ends with findings. The repair workflow uses a different target, [the proposed copy](../examples/review/benchmark.py), so anyone can still reproduce the original failures.

| Step | What the agent does | Evidence |
| --- | --- | --- |
| Proposer | An Omega tool calls Tirion in ask mode with three fixed contract examples. Tirion selects one correction per function from reviewed alternatives. An allowlist rejects unknown output. Only local Python templates are written. | [Recorded proposal](night-01/proposal.json) |
| Verifier | Runs the proposed file in the isolated Docker executor against the reference at each failing input and its immediate neighbours. | [Nine actual observations](night-01/validation.json) |
| Gatekeeper | Combines verification with the latest public SonarQube analysis snapshot. Requires a clean main checkout, the committed candidate, matching revision and analysis ID, a passing gate and new security rating A. | [Implementation](../src/review-gate.ts) and [negative tests](../tests/review.test.ts) |

The three regression inputs were transcribed from [night-01](night-01/README.md). **Tirion chooses between two pre-written, valid corrections per failure.** For example, packing can use ceiling division or count the remainder. The [six formulas](../src/review-candidate.ts) are fixed in advance. This demonstrates handoff and verification. Open-ended repair is outside the experiment. The Omega policies are deterministic. The result is advisory and never merges changes or modifies the benchmark.

## Check the existing proposal

From the repository root on Linux, use Node 22.24, the locked npm dependencies and the pinned local Docker image listed in validation.json. Use a Docker-enabled account. Do not grant additional permissions to untrusted code.

```bash
node --test tests/review.test.ts
node src/review.ts --verify
```

The verified checkout values were 4,999 → 4,999, 5,000 → 4,500 and 5,001 → 4,501. Compare the original wrong result of 5,000 with the [generated regression](night-01/test_checkout_faulty_5000.py). The verifier checks the same expected values through independent reference functions.

## Fetch a fresh decision

Run on a clean main checkout. Gatekeeper reads the newest public SonarCloud analysis for this project, requests the gate by its analysis ID and compares the revision to Git. No token or snapshot file is needed. This command sends only the project, branch and analysis identifier to SonarCloud. It never submits code or starts an analysis.

```bash
node --network-family-autoselection-attempt-timeout=3000 src/review.ts --gate
```

A nonzero status means hold or unavailable. HUMAN_REVIEW only invites a human decision. The gate is advisory and does not enforce GitHub branch protection.

## Repeat proposal generation

A fresh proposal is optional and uses Tirion subscription quota. In a disposable copy where examples/review/benchmark.py does not exist, run `node src/review.ts --propose` after signing in to Tirion. An existing candidate is never overwritten. Never run proposal generation on the original overnight directory.

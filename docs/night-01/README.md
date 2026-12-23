# Morning brief · Night Depot

**Hold the release for review.** A 5,000-cent basket misses a 500-cent discount. A 500-gram parcel costs 75 extra. A full carton triggers an order for an empty second box. These are three seeded defects in a controlled benchmark. No customer orders were processed.

| Priority | Reproduce | Expected | Observed | Next review |
| --- | --- | --- | --- | --- |
| 1 · Checkout | [5,000 cents](test_checkout_faulty_5000.py) | 4,500 | 5,000 | Apply the discount at the inclusive threshold. Check 4,999 and 5,001. |
| 2 · Postage | [500 grams](test_postage_faulty_500.py) | 350 | 425 | Keep the base rate through 500 g. Check 499 and 501. |
| 3 · Packing | [12 items](test_cartons_faulty_12.py) | 1 | 2 | Check exact multiples and zero. Test 11 and 13 alongside 12. |

## What happened overnight

From 01:27:57 to 07:33:05 IST on 23 December 2026, Detectra completed **2,460 batches** in Docker. Of 39,420 cases, 38,834 matched their references and 586 failed. Those failures collapse into three actionable examples. All three intentionally faulty functions were flagged. None of the three controls were flagged. There were zero inconclusive results, exceptions, timeouts or invalid cases. [Run summary](run-summary.txt)

The [timestamped timeline](timeline.csv) contains all 9,844 event rows, retaining only time, event type, task and recorded active milliseconds. The private originals are identified by [SHA-256](original-sha256.txt). The timeline contains 4,921 distinct completed tasks, one planning task and two per batch. Wall time includes startup and finalization. The run recorded 21,908.912 active seconds. It used deterministic policies and isolated Python calls. Live model planning was demonstrated separately. The log alone cannot prove absence of human input.

## Follow one handoff

| UTC on December 22 | Event |
| --- | --- |
| 19:57:57.858 | Planning committed. |
| 19:58:13.070 | Challenger committed 27 distinct inputs for cartons_faulty, round 0, seed 20261223. |
| 19:58:13.087 | Investigator started the same batch. |
| 19:58:35.933 | Investigator committed its results. |

The original benchmark, generated tests and overnight report remain unchanged. Reproduce the regressions only in the isolated environment described in the repository. A failure against the original faulty implementation is expected.

## What happens if a worker dies?

A [separate recovery exercise](recovery.txt) killed a real worker after four commits using the simulation executor. The restart resumed at cartons_faulty(1) and finished with 25 unique commits across planning and 12 batches. This exercise was separate from the uninterrupted Docker run. Reproduce the assertions with `node --test --test-name-pattern=SIGKILL tests/hunt.test.ts`.

Before accepting any repair, verify the three examples and their neighbours against the proposed copy. Check the [SonarQube gate](https://sonarcloud.io/dashboard?id=PRATYAKSHA-PRASAD_DETECTRA) for the exact published revision. A local test pass alone cannot authorize a release.

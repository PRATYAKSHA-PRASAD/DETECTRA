# Morning brief · Three orders to hold

**A shopper missed a 500-cent discount. A 500 g parcel cost 75 cents too much. Twelve items filled one carton, yet packing requested two.** These are seeded examples from Night Depot. No customer orders were processed.

**Recommendation · Hold the original benchmark for review.** Start with checkout. A single failing input exposed the largest overcharge in these examples.

| Order and regression test | Expected | Observed | What to check next |
| --- | ---: | ---: | --- |
| [5,000-cent basket](test_checkout_faulty_5000.py) | 4,500¢ | 5,000¢ | Apply the discount at 5,000. Check 4,999 and 5,001. |
| [500 g parcel](test_postage_faulty_500.py) | 350¢ | 425¢ | Keep 500 g in the base rate. Check 499 and 501 g. |
| [12 items](test_cartons_faulty_12.py) | 1 carton | 2 cartons | Check 11 and 13 items, then zero and exact multiples of 12. |

## Why 586 failures need three fixes

**584 of 586 failing inputs exposed the same packing defect.** Checkout and postage each failed once. Ranking by frequency alone would bury both overcharges. In a [separate follow-up](../REVIEW.md), a proposed copy passed [nine checks](validation.json) at the three boundaries and their immediate neighbours. A reviewer still decides whether to accept it.

## The overnight record

**23 December 2026 · 01:27:57–07:33:05 IST** · Docker completed 2,460 batches in 21,908.912 active seconds. Deterministic Omega agents tested 39,420 cases against independent references. Of those, 38,834 matched and 586 failed. All three seeded defects surfaced and all three controls stayed clear. There were no inconclusive results, exceptions, timeouts or invalid cases. [Run summary](run-summary.txt)

Follow one handoff in the [timeline](timeline.csv). At 19:58:13.070 UTC on 22 December, Challenger committed 27 inputs for `cartons_faulty` in round zero. Investigator started 17 ms later and committed its result at 19:58:35.933. The timeline retains 9,844 events and 4,921 distinct completions. Logs alone cannot establish whether a person intervened.

[Original file hashes](original-sha256.txt) · [Isolated regression instructions](../OPERATIONS.md#reproduce-one-generated-python-test) · [Separate Docker restart](../demo-01/README.md) · [Separate simulation](recovery.txt)

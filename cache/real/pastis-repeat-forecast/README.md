# Pastis repeat-audit forecast

**Keep the repeat forecast as a research benchmark for rerun audits.** It had the lowest Pastis Brier point estimate, but both primary paired intervals included zero. Across the 11-venue panel, both Brier intervals favored the repeat forecast. Reusing the last exact rate still gave lower panel MAE. This was one same-day window for one merchant and neighborhood. Performance on new questions and response to website edits remain unmeasured. A separate evidence-conditioned simulator rerun can consume edited site text when retrieval supplies it.

## Prospective scores

All 26 questions had three scorable fresh Google answers. Pastis appeared in 18/78 answers and on 12/26 questions. The panel had 62/286 fresh positive question–venue pairs. Brier averages the loss for each of the three binary Google outcomes within a question. MAE and bias are percentage points against the observed question rate. Intervals use 10,000 paired prompt-cluster draws within the historical positive and negative strata.

| Forecast | Pastis Brier | Pastis MAE | Pastis bias [95% CI] | Panel Brier | Panel MAE | Panel bias [95% CI] |
|---|---:|---:|---:|---:|---:|---:|
| Discounted repeat | .1385 | 17.87 | +1.61 [−7.18, +10.40] | .0714 | 9.33 | +0.03 [−1.92, +2.21] |
| Last exact rate | .1709 | 17.95 | +5.13 [−3.85, +15.38] | .0812 | 8.28 | +1.05 [−1.05, +3.61] |
| Intent history | .1780 | 21.50 | −3.67 [−13.84, +6.23] | .0932 | 13.42 | −1.51 [−4.69, +1.42] |

Adding exact-prompt memory with discounting gave a Pastis Brier difference of −.0395 [−.0985, +.0190] against intent history. Discounting the last exact rate gave a difference of −.0324 [−.0890, +.0071]. Both Pastis comparisons are inconclusive. The corresponding panel differences were −.0218 [−.0354, −.0086] and −.0098 [−.0203, −.0016].

| Historical Pastis stratum | Fresh positive questions (mentions) | Pastis Brier repeat / exact / intent | Pastis repeat MAE / bias | Panel Brier repeat / exact / intent |
|---|---:|---:|---:|---:|
| Positive | 8/13 (14/39) | .1911 / .2393 / .2596 | 24.71 / +4.90 | .0784 / .0917 / .0997 |
| Negative | 4/13 (4/39) | .0860 / .1026 / .0964 | 11.03 / −1.67 | .0644 / .0707 / .0867 |

Across the eleven individual venues, the repeat forecast had lower observed Brier loss than intent history for all eleven and lower loss than the last exact rate for six. Excluding Pastis, the ten-venue averages were .06469 for the repeat forecast, .07222 for the last exact rate and .08471 for intent history. These descriptive comparisons use the same 26 questions, which were selected around Pastis.

Archived Haiku had 72/78 scorable runs, including 37/39 on prior positives and 35/39 on prior negatives. Its six abstentions left one prior-negative question with no scorable runs, and 23 questions had all three. On 25 shared questions, Pastis Brier was .1440 repeat and .3244 raw, MAE 18.46 and 33.33 pp, and bias +1.55 and −1.33 pp. The panel Briers were .0730 and .1422. Using intent history only on the one missing question yielded all-26 raw-with-fallback Brier of .3122 Pastis and .1382 panel.

## Detection

A fresh positive has at least one textual mention in three new answers. Raw Haiku calls a positive if any scorable archived run names the venue. Repeat calls a positive at next-answer probability ≥.20. With three scorable historical Google runs, that threshold reproduces the historical any-mention classification for each venue. Accordingly, Pastis recall at this threshold was 8/8 for historically positive questions and 0/4 for historically negative questions.

| Pastis support and forecast | Recall | False positives | Precision | Correct |
|---|---:|---:|---:|---:|
| All 26, repeat | 8/12 | 5/14 | 8/13 | 17/26 |
| Common 25, repeat | 8/12 | 5/13 | 8/13 | 16/25 |
| Common 25, raw Haiku | 3/12 | 3/13 | 3/6 | 13/25 |

In the previously positive stratum, raw Haiku had 3/8 recall, 1/5 false positives and 7/13 correct. In the previously negative stratum on shared support, it had 0/4 recall, 2/8 false positives and 6/12 correct. Repeat was correct on 8/13 and 8/12 respectively on those same strata. On 275 shared panel pairs, repeat recalled 44/61 with 19/214 false positives and 239 correct. Raw Haiku recalled 15/61 with 10/214 false positives and 219 correct. [Full scores, intervals and denominators](results.json)

## Design and collection

The diagnostic reused 26 exact customer questions from 70 previously distinct questions. It included all 13 with prior Google Pastis mentions and picked one unique historical negative per positive. The source cohorts contributed positive/negative counts of 3/2 from organic, 4/5 from replication and 6/6 from #35. Eleven matches used the same cohort and intent and two used the same intent. The seal includes the 15 cohort-by-intent strata, pairing order, exact text and full panel probabilities. The separate discovery outcomes were excluded. Equal positive and negative enrollment makes this an enriched diagnostic with no search-volume weighting. [Protocol](protocol.md) · [Selection and probabilities](locked.json) · [Historical labels and source hashes](history.json)

Commit `46112ea` froze the selection, forecasts, thresholds, label extraction and scorer at 22:47:58 UTC on December 12, 2026. The 78 later String MCP calls started at 22:49:02–22:52:11 UTC and returned at 22:49:08–22:52:18 UTC. The earlier reference windows were 05:58–05:59, 06:28–06:30 and 21:37–21:39 UTC on the same day. All 78 responses scored. Each has its own transport identity, with zero exact duplicates across raw AI Mode text or scored visible prose and zero matches against available historical text hashes. The collector used the previous English Meatpacking location (40.7406, −74.008, 1 km radius) and the same String request without Google account cookies supplied by the client. It read no earlier answer cache. Upstream cache policy and the provider's Google session internals are unobservable.

The String account spend increased by $0.0936 across five authenticated balance reads, with 78 calls and zero retries. The account-level delta may include concurrent usage. The same blind venue matcher scored visible prose, excluding place cards and citation metadata. Only labels, hashes and timestamps are tracked. Raw answers and envelopes are kept in the ignored local cache. [Collection receipt](receipt.json)

## Check against the deployed app’s audit exports

The [merchant example plan](example-merchant-recheck.json) uses the original 50-question Pastis audit, including the three earlier answers to each of its ten fast-mode questions. It uses the app’s exported mention definition, which can include place cards. All inputs are from before the [fresh 22:02 UTC recheck](../../exports/pastis/2026-12-12T22-02-00-045Z/batch.json).

In a retrospective replay, the ten forecasts averaged 16.1% and the later check named Pastis on 2/10 questions. Repeat Brier was .1311, compared with .1667 for the last exact rate and .1230 for intent history alone. The latest capture has just one answer per question. This product example uses different questions and a different mention definition from the 26-question text-only study. Keep the two scorecards separate.

## Apply and replay

Run the opt-in `forecast-repeat` command on saved real audit exports. The example runs offline and returns counts, the historical prior and the probability of a mention on one future answer. [2A command and input format](../../../docs/2a-simulator.md#forecast-a-repeated-merchant-question) · [Example plan](example-plan.json)

For an unchanged merchant, supply one historical row per distinct question for the venue, keyed by exact question identity. The prior excludes that identity across all historical runs. Then supply the count of mentions and scorable answers in the most recent exact-prompt audit. A probability concerns one future answer. The functions have no provider or production dependencies.

```python
from forecast import intent_prior, repeat_probability

history = [("question-2", "group_dinner", 1, 3), ("question-3", "quick_lunch", 0, 3)]
prior = intent_prior(history, "question-1", "group_dinner")
probability = repeat_probability(1, 3, prior)
```

Run these offline from the repository root. Import the functions above from this packet directory or add it to the Python module path. The last check requires the original ignored String envelopes and the project's Node dependencies.

```sh
python3 -B cache/real/pastis-repeat-forecast/packet.py
python3 -B cache/real/pastis-repeat-forecast/score.py | cmp - cache/real/pastis-repeat-forecast/results.json
node --import tsx cache/real/pastis-repeat-forecast/labels.ts | cmp - cache/real/pastis-repeat-forecast/receipt.json
```

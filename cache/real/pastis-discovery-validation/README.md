# Fresh Pastis local discovery validation

**Keep the candidate research-only.** The frozen rule admitted zero supplemental passages across 30 questions. The candidate supplied the same evidence and reproduced the same raw and calibrated predictions as the baseline. Both arms had 56/90 scorable answers and missed Pastis on the one Google-positive question with a shared scorable prediction. The second positive question had no scorable model answer.

This experiment compares the existing #35 simulator retrieval with a geographically pinned, ordinary-search supplement on 30 fresh questions. The questions balance date night, cheap eats, group dinner, quick lunch and drinks around the Meatpacking District. The [preregistered protocol](protocol.md), [exact questions](prompts.json) and [10 broad queries](intent-queries.json) were committed at `968be5b` before live collection. The [overlap check](freshness.json) covers the tracked prompt archives, including the #39 recheck. A manual review looked for obvious paraphrases. Semantic independence remains a judgment call.

The supplement starts with actual place-card names returned on two ordinary searches per intent. It requires a qualifying ranked publisher snippet containing the name and a descriptor from the original question. It adds up to four distinct corroborated venues when at least two qualify. The original context stays in the same order in all three paired schedules. The experiment keeps the target and scoring registry outside supplemental selection and keeps Google AI Mode out of retrieval. Source recall measures whether available evidence names a venue. It does not verify a publisher's claim or a recommendation's factual accuracy.

## Related decisions for 2A

| Use case | Finding | What to use |
| --- | --- | --- |
| New customer question | Raw Haiku missed both questions where Google named Pastis. It produced a scorable answer on 56/90 runs. | Show measured Google results as the current baseline. Use the calibration report to display caught, missed and unscorable questions. [2A CLI](../../../docs/2a-simulator.md) |
| Forecasting the same question again | A same-day repeat test with 78 new Google answers reduced eleven-venue Brier loss from .0932 for intent history and .0812 for the last exact rate to .0714 for a discounted combination. Pastis alone was inconclusive. | Use this as an experimental forecast for a previously audited question in the same place. [Repeat test](../pastis-repeat-forecast/README.md) |
| Picking a new calibration rule | The learned history weight worsened panel Brier to .03711 versus .03241 for the fixed blend. Adding source evidence produced .03238, with a paired interval spanning zero improvement. | Keep the fixed blend as the comparison for future tests. [Learned weight](../pastis-forecast-weight/README.md) · [Source evidence](../pastis-evidence-forecast/README.md) |
| Forecasting a website edit | The full-page retrieval arm changed five inputs and recovered no additional Pastis-positive questions. These experiments observed unchanged sites. | Show conditional simulator output and verify lift through a later live audit. [Passage experiment](../pastis-passage-discovery/README.md) |

## Results

Google AI Mode produced 90/90 scorable answers and three distinct visible texts per question. Upstream cache behavior was unobservable. Google named Pastis in 2/90 answers across two questions. Each Haiku arm returned 56/90 scorable answers, 32 abstentions and two invalid recommendations. The shared prompt sample was 23/30 and the shared run-slot sample was 56/90. Fourteen questions had all three repeats scorable in all arms. The required coverage was 29 prompts and 86 runs per arm. Groups and drinks had the lowest model coverage at 8/18 and 7/18.

| Pastis sample | Prompts | Forecast, same in both arms | Bias | 90% CI | ±5 pp TOST p |
| --- | ---: | --- | ---: | --- | ---: |
| Common prompts, all available repeats | 23 | Calibrated | +4.23 pp | +1.37 to +7.08 pp | 0.3227 |
| Common prompts, all available repeats | 23 | Raw | −1.45 pp | −3.94 to +1.04 pp | 0.0114 |
| Common repeat slots | 23 | Calibrated | +3.50 pp | −0.24 to +7.24 pp | 0.2491 |
| Common repeat slots | 23 | Raw | −2.17 pp | −5.91 to +1.56 pp | 0.1035 |
| Complete cases | 14 | Calibrated | +5.10 pp | +2.03 to +8.17 pp | 0.5224 |
| Complete cases | 14 | Raw | 0.00 pp | Unavailable | Unavailable |

Raw Haiku assigned zero probability to Pastis on every scorable question. That matches always-absent on this sample. The primary raw TOST p-value reflects low average bias on a sparse, partially observed target. It fails the coverage and detection gates, and the common-slot sensitivity exceeds the equivalence bounds. The complete cases had zero Google positives and zero variance in the raw question differences. The calibrated test missed equivalence in all three samples.

| Forecast, same in both arms | Pastis Brier | Pastis MAE | Panel mean bias | Panel Brier | Panel MAE |
| --- | ---: | ---: | ---: | ---: | ---: |
| Raw | 0.0145 | 1.45 pp | −1.71 pp | 0.0408 | 4.08 pp |
| Calibrated | 0.0175 | 5.78 pp | +2.23 pp | 0.0324 | 7.06 pp |
| History alone | 0.0355 | 10.12 pp | +6.17 pp | 0.0436 | 10.56 pp |
| Always absent | 0.0145 | 1.45 pp | −3.29 pp | 0.0329 | 3.29 pp |

These losses use the 23 common prompts. Every candidate-minus-baseline Brier and MAE difference is zero, with 90% prompt-cluster intervals of [0, 0] for raw and calibrated forecasts on Pastis and the whole panel. The identical evidence and inference explain the degenerate intervals. The history blend improved panel Brier and worsened panel MAE and both Pastis losses. [Full paired, standalone and complete-case scores](results.json)

For Pastis, each raw arm had 0/1 true-positive detections and 0/22 false positives on common prompts. One Google-positive and six Google-negative prompts had no scorable model run. The deterministic source audit covered 0/2 Pastis-positive prompts and named Pastis on 1/28 negative prompts. Across the eleven-venue panel, both arms covered 5/21 Google-positive prompt–venue pairs and included 10/309 negative pairs. On common prompts the panel counts were 3/14 and 4/239. The reader named a panel venue ten times per arm, each with a name match somewhere in its supplied sources. [Run labels](observations.json), [source labels](source-check.json)

## What limited the candidate

All 30 questions had a new place-card name in the broad retrieval inventory. Only two questions had an eligible snippet containing a registered descriptor, both in quick lunch. Neither snippet named a new place-card venue. Zero venues cleared qualification, even before applying the two-venue minimum. These results isolate a mismatch between the shared intent queries and the specific user constraints.

For a future preregistered batch, direct some of the independent retrieval budget toward unbranded searches for the actual constraints and require descriptive evidence on the resulting venues. Check that supplemental passages reach the reader before paying for a full model comparison. Use a separate fresh cohort with enough observed Pastis positives for the enriched detection gate. The current result measures unchanged-site forecasts. Responsiveness to site edits requires an independent before-and-after evaluation.

## Collection

Signed-in String returned 40 ordinary searches, 83 successful publisher fetches and 90 Google AI Mode responses. The account spend increase was $0.2821, including any concurrent account activity. One balance read was rate-limited and the collector resumed with one-minute pacing. Data requests needed no retries. Haiku made 90 real calls through the Surfaced project credential helper. The other 90 paired slots reused responses after exact POST-byte comparison. No run changed shared source order. The raw outputs, blind model labels and both arms’ calibrated rates were sealed before the first Google AI Mode request. [Collection manifest](collection-manifest.json), [sealed forecasts](calibrated-predictions.json)

## Replaying the experiment

From the repository root, run the Python standard-library scorer. It checks the observation and source-label hashes, uses the pinned historical observations from #35 and reads the 90 planned run pairs with explicit missingness. The public packet includes labels, source decisions and collection receipts. It excludes raw answer bodies, page text and authentication material.

```sh
python3 -B cache/real/pastis-discovery-validation/score.py
python3 -B cache/real/pastis-discovery-validation/check-freshness.py
```

With the original ignored private cache, the following commands rebuild evidence and provider requests without making any app calls. The evidence replay uses the saved ranked baseline plan and signed-link destination receipts. The Haiku replay reconstructs the actual provider POST bodies and uses their saved response envelopes, including byte-identical paired-slot reuse. The label export verifies the authenticated String response envelopes and Anthropic request receipts against the scored records.

```sh
node --import tsx cache/real/pastis-discovery-validation/evidence.ts replay
node --import tsx cache/real/pastis-discovery-validation/haiku.ts replay
node --import tsx cache/real/pastis-discovery-validation/labels.ts
```

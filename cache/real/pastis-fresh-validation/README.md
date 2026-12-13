# Fresh Claude validation against Google AI Mode

**The history-calibrated forecast reached p = 0.1831 on the ±5 percentage point equivalence test. Raw Haiku scored p = 0.3739 on the same questions.** Calibrated Pastis bias was −1.31 percentage points (90% CI −8.14 to +5.51). The interval exceeds both bounds. The preregistered test required p < 0.05 and ≥95% scorable runs. Haiku supplied 80/90 scorable answers (88.9%). The evidence does not support deploying this as a validated ±5-point predictor.

## Experiment

The [protocol and 30 queries](https://github.com/clarkejayden/surfaced/tree/2c54ac3/cache/real/pastis-fresh-validation) were committed before acquisition. We kept the original margin, α = 0.05, model, geography and matcher. The new deterministic forecast averages raw Haiku’s per-question mention probability and an intent-specific historical rate estimated from 40 different, earlier Google audit questions. No new Google answers entered that calculation. The source pages and model settings stay the same for both forecasts.

Each of the 30 new unbranded queries received three Google AI Mode requests and three planned Haiku simulation runs. The six queries in each of five search intents form a fixed test panel for one NYC neighborhood. All 90 Google answers were scorable. Each question returned three distinct visible answer texts. The original transport captures matched 90 distinct String calls. Google named Pastis in 9/90 observed answers and Haiku in 5/80 scorable answers. Haiku abstained eight times and two generated recommendations failed source validation. These outcomes remain missing for mention-rate denominators. One question had no scorable Haiku answer. The primary sample comprised **29 paired questions**, with equal weight for each.

## Results

| Forecast | Mean Pastis bias | 90% interval for bias | Equivalence p-value | Pastis Brier | Eleven-venue Brier | Eleven-venue mean absolute error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Calibrated Haiku | −1.31 pp | −8.14 to +5.51 pp | 0.1831 | 0.0836 | 0.0561 | 8.17 pp |
| Raw Haiku | −3.45 pp | −11.58 to +4.68 pp | 0.3739 | 0.1034 | 0.0697 | 7.05 pp |
| Intent history alone | +0.82 pp | — | — | 0.0947 | 0.0645 | 10.82 pp |
| Always absent | −10.34 pp | — | — | 0.1034 | 0.0742 | 7.42 pp |

Lower Brier means better probability predictions against individual Google outcomes. The blend beat both components on that measure. Its mean absolute mention-rate error was higher than raw Haiku’s across the panel and for Pastis (12.61 versus 10.34 pp). The between-question standard deviation of the Pastis rate gaps decreased from 25.73 to 21.62 pp. Required prompt coverage passed (29/30). Required Haiku run coverage failed (80/90). Among only the 23 questions with every run scorable, calibrated bias was −5.60 pp (90% CI −12.65 to +1.46, p = 0.5572). This sensitivity matters because abstentions affected which questions contributed to the primary result.

The previous lowest recorded equivalence p-value, 0.2471, came from raw Haiku on a different 25-question sample. Use 0.3739 as the raw comparator for the new result. The t test treats the 29 question-level differences as independent and uses an approximate t interval. Repeats share the same question, day and location. The intent mixture and limited geography constrain transfer. Neither the mean-bias result nor the probability score validates responses to edits.

## What limited accuracy

Raw Haiku recovered **one of the six questions** on which Google mentioned Pastis. It also named Pastis on one Google-negative question. Four of the five missed positive questions lacked a text mention of Pastis anywhere in the frozen sources. On the fifth, a date query about bar seats, a frozen source named Pastis and Haiku omitted it. Independent retrieval and selection are separate improvement targets. Keep this batch sealed and judge any future changes on fresh questions. [Per-question source check](source-check.json)

## Replay

Run `python3 -B cache/real/pastis-fresh-validation/score.py` from the repository root. It reproduces [the full results](results.json) from [the 90 paired labels](observations.json), the frozen prompt list and the two committed historical Google batches. The original paired TOST implementation is shared with the [earlier validation](../pastis-replication/baseline-gate/README.md). The analysis and public replay use no API credits.

The [collection manifest](collection-manifest.json) records the evidence and reference seals, model settings, statuses, retrieval coverage, hashes, usage and times. One of 90 publisher fetches returned HTTP 404, leaving its ranked snippet available. One additional excluded diagnostic checked the redirect service. Source bodies and provider credentials are outside the public packet. With the original private local cache, `node --import tsx cache/real/pastis-fresh-validation/haiku.ts replay` verifies the Haiku outputs and `node --import tsx cache/real/pastis-fresh-validation/inspect-sources.ts` reproduces the source check.

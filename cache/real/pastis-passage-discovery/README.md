# Exploratory cross-query publisher passages

The locked discovery experiment's initial independent-expansion rule added no sources. This separate third arm asks whether descriptive passages from already cached independent publisher pages change Haiku's unchanged-site predictions. The original primary TOST and its two arms remain intact. This arm's [protocol](protocol.md) was committed at `d59f1e2` before access to the new Google labels. Its treatment and predictions were sealed separately. See the [receipt](receipt.json) for UTC times, model usage and content hashes. Source bodies, exact questions in transit, provider IDs and answer bodies remain in the private archives and ignored experiment cache.

## Retrieval and generation

The corpus had 173 planned captures across the two pinned ordinary archives. Seventy-two pages met the HTTP status, public URL, host and content checks. The dictionary contained 127 distinct normalized local-card names. The rule found ten descriptor-bearing passage candidates before applying each question's baseline deduplication and ranking. Exactly five questions gained a new source. Each gained one passage, with no same-URL extensions on the actual cohort. Four passages came from discovery captures and one from the earlier validation ordinary archive. One of the five came from a same-intent origin. The algorithm and frozen-input wire verification both replay offline.

The provider completed 15 new Haiku 5.5 requests, with 110,955 input tokens and 11,183 output tokens, no cache creation or cache reads, and no retries. The other 75 slots replayed the discovery owner's sealed baseline responses. Their serialized POST hashes and successful responses were verified. Billing was unavailable in the provider responses. No other provider or new search or publisher retrieval was used. The baseline's and treatment's new generations occupy separate provider windows.

After the prediction seal and before reference scoring, a review of the five selections found three association errors. One described a steakhouse while the recognized local-card venue in the same sentence referred to a different business. One treated a common verb as a restaurant name. One interpreted a figurative room description as a venue name. The other two passages addressed one descriptor each, with no direct support for the full original constraints. The model received the selected publisher wording, and the card-to-passage associations were kept in the private provenance. These errors are part of the frozen result. The original source matcher found the same 15 question–venue pairs in both arms, including one Pastis pair. This textual coverage measure can also count ambiguous mentions.

## Replay

Run from the repository root. The keyless score uses only the derivative [labels](labels.json), the receipt, the original fixed prior and the discovery owner's public manifest and labels. Set the path argument to that public packet if it is in a different worktree. It verifies the original observation and source hashes and the same sealed baseline. Positional derivative labels avoid duplicating the original prompt IDs.

```sh
python3 -B cache/real/pastis-passage-discovery/score.py /path/to/pastis-discovery-validation
```

The three private replay commands below require the ignored sealed archives at the paths in `common.ts`. `export.ts` creates the public derivative packet once and refuses to overwrite it. The tests cover headings, navigation, mention boundaries, duplicate evidence, same-intent priority, distinct publishers, the selection cap and same-URL extension at the original source index.

```sh
node --import tsx --test cache/real/pastis-passage-discovery/extract.test.ts
node --import tsx cache/real/pastis-passage-discovery/freeze.ts replay
node --import tsx cache/real/pastis-passage-discovery/predict.ts replay
```

## Shared-reference result

The passage arm and baseline had identical scored Pastis and 11-venue accuracy on this cohort. The 23 common questions include all 56 scorable slots from each Haiku arm, against 69 Google answers. Google scored 90/90 across all 30 questions. Baseline had 32 abstentions and two invalid outputs. Treatment had 33 abstentions and one invalid output. Of the 15 fresh slots, one baseline invalid output became scorable and one baseline scorable slot became an abstention. All 55 shared scorable slots had identical panel mention sets. The five changed questions contained zero Google-positive Pastis questions and two Google-positive panel pairs, both missed by both readers.

The following metrics are identical in both arms on the 23 common questions. Calibration averages the model's rate with the pinned 40-question historical intent prior at 50:50.

| Venue set | Forecast | Mean bias (pp) | Brier | MAE (pp) |
| --- | --- | ---: | ---: | ---: |
| Pastis | Raw | −1.45 | 0.01449 | 1.45 |
| Pastis | Calibrated | +4.23 | 0.01751 | 5.78 |
| 11 venues | Raw | −1.71 | 0.04084 | 4.08 |
| 11 venues | Calibrated | +2.23 | 0.03241 | 7.06 |

Both raw estimates met the ±5 pp TOST on the common-question analysis (90% CI −3.94 to +1.04 pp, p=0.01135). The raw result equals always predicting Pastis absent. Neither calibrated estimate established equivalence (90% CI +1.37 to +7.08 pp, p=0.32268). With 55 matched slots, neither raw nor calibrated established equivalence (p=0.10353 and 0.24912). The 13 complete questions contained zero Pastis positives, giving constant zero raw error and no raw TOST under the original scorer. Complete-case calibrated p=0.59382. Standalone denominators and scores match the common-question estimates in this run. All measured candidate-minus-baseline Brier and MAE deltas and 90% prompt-cluster intervals were zero, reflecting identical scored losses on the observed questions.

| Coverage on all reference questions | Baseline and treatment |
| --- | ---: |
| Pastis source positives covered | 0/2 |
| Pastis source false inclusions | 1/28 |
| Panel source positives covered | 5/21 |
| Panel source false inclusions | 10/309 |

On common questions, neither reader detected the one Google-positive Pastis question or named it on the 22 Google-negative questions. The other Google-positive Pastis question had no scorable answer in either arm. Across common questions and all 11 venues, both readers recovered 2/14 positive pairs and named 2/239 negative pairs. Both source and reader audits found zero gained or lost positive or negative pairs. The [full score](results.json) reports common slots, complete cases, history and always-absent benchmarks, and prompt-cluster uncertainty for the transitions.

The owner's Google requests ran from 22:33:40 to 22:42:00 UTC. The retrieval rule was committed at 22:32:58 UTC. The first 20 Google attempts started before treatment input sealing (22:35:33 UTC), and the first 30 started before prediction sealing (22:36:01 UTC). The worker stayed blind to the new reference records until after the seals. This exploratory comparison found no improvement and had little exposure to reference-positive questions. It estimates unchanged-site agreement only.

Both keyless score replays produced identical files against the owner's public packet at `8101d83`. All 147 repository tests and three focused passage regressions passed. The repository's standard TypeScript projects passed. A separate strict type check of the frozen experimental runner flagged inference in two wire-verification bindings under TypeScript 7.0.2. Its executable checks and sealed offline replay passed.

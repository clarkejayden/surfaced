# Pastis visibility baseline for Jayden

A [25-question replication with error estimates and regression plots](../pastis-replication/accuracy-report.md) is now available. It measures the same model on new searches.

Use [real.json](real.json) and [simulated.json](simulated.json) as shared `AnswerRecord[]` for the unchanged website. Join on the [prompt IDs](fresh-prompts.json) and compare the three-run groups. Use Kian’s [pinned business registry](https://github.com/clarkejayden/surfaced/blob/8c736dd5c0ed96178b1b418fe5a1cb589330f863/cache/exports/pastis/businesses.json) with the two combined-name entries removed by [prepare.mjs](../pastis-kian/prepare.mjs). For a homepage rewrite, use the [2b editable fixture and commands](../pastis-meatpacking/README.md). Its frozen contexts explicitly include the homepage, making it possible to ask whether an edit helps once the model reads it.

## What changed

The previous simulator supplied Pastis’s own page for every eligible prompt. The revised mode uses ordinary localized Google results and local place cards collected with String. Search position decides which pages the model can read. The registered test used Claude Haiku, three seeded source orders, the same text-only matcher on the observed and simulated answers, and the same 1 km Meatpacking search location as Kian. The actual Google AI Mode responses are the reference. Local cards can provide evidence to the simulator. The scorer counts a named business in answer text. [Evaluation protocol](evaluation.md) · [Historical conditional calibration](../pastis-kian/README.md)

| Unchanged site, fresh evaluation | Google names Pastis | Simulator names Pastis | Gap | Matched prompts | Correlation across named businesses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prior configuration, on its scorable prompts | 7/39 | 31/38 | +63.6 pp | 13/15 | 0.468 |
| Revised retrieval, on those same prompts | 7/39 | 11/39 | +10.3 pp | 13/15 | 0.319 |
| Revised retrieval, all fresh prompts | 7/45 (15.6%) | 11/45 (24.4%) | +8.9 pp | 15/15 | 0.268 |

The revised simulator named Pastis on all three questions where Google named it at least once, plus one additional question. All 45 revised simulations scored. The prior configuration produced six abstentions and one error after a single retry of failed calls. Across competitors the revised model agreed less well with Google on the 13 common prompts. The 45 answers are three repetitions of 15 questions for one venue in one neighborhood.

None of the 45 prompts across tuning and fresh evaluation retrieved the exact editable Pastis homepage as fetched page text. Pastis still appeared through third-party evidence and local cards. This sample cannot estimate the effect of a homepage edit. Display that edit as inapplicable for this retrieval set. The separate editable fixture can demonstrate conditional page changes. No customer site was edited, and both numbers in every row above are before any change.

## Replay

From the repo root after installing dependencies, these commands run without provider credentials.

```sh
node --import tsx src/simulator/cli.ts compare cache/real/pastis-organic/real.json cache/real/pastis-organic/simulated.json
node --import tsx cache/real/pastis-organic/replay.mjs
```

The replay regenerates [results.json](results.json) from [per-run mentions, status, retrieval URLs and source hashes](observations.json). The compact historical experiment and the revised one each used 30 tuning prompts before the fresh evaluation. On the 20 tuning prompts both configurations could score, the original target gap was +93.2 pp and the revised gap was +3.6 pp. Across all 30, the revised method identified Pastis on one of Google's four positive questions. It abstained on 29 of 90 runs. Use the real audit for observed visibility and label any future effects as simulated until measured in a subsequent audit.

For a new business, the [String capture and freeze instructions](../../../docs/2a-simulator.md) produce a new dated snapshot set from ordinary search. The full text of the retrieved third-party pages stays in the local capture cache.

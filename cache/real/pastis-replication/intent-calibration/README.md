# Does audit history improve Claude's baseline forecast?

A simple calibration reduced the eleven-venue Brier score from **0.0873 to 0.0640** on the later 25 questions. A forecast using only the earlier Google audit scored **0.0645**. Most of the improvement is explained by how often Google previously named each venue for each search intent. The experiment gives little evidence that the blend adds predictive information beyond that history. These numbers concern unchanged-site probabilities in one neighborhood.

Each forecast was scored against 75 real Google AI Mode answers. Claude Haiku returned 67 scorable answers across the same 25 questions and abstained eight times. All 25 questions were usable. The historical rate uses the separate 15-question audit, with three successful Google answers per question. The blend gives Claude's simulated mention rate and that historical rate equal weight. Runs are repetitions, and the panel contains the same eleven venues throughout.

| Forecast | Eleven-venue Brier | Pastis Brier | Eleven-venue mean absolute error | Pastis mean absolute error |
| --- | ---: | ---: | ---: | ---: |
| Claude | 0.0873 | 0.1600 | 8.97 pp | 16.00 pp |
| Claude plus intent history | 0.0640 | 0.0920 | 10.13 pp | 14.49 pp |
| Intent history alone | 0.0645 | 0.0702 | 12.29 pp | 12.98 pp |
| Always absent | 0.0727 | 0.0800 | 7.27 pp | 8.00 pp |

Lower values are better in every column. Brier score measures squared error against the individual Google answer outcomes. Mean absolute error measures the distance between the simulated and observed mention rates for each question and venue. The blend moderated some overconfident predictions but increased the panel's mean absolute error by 1.16 percentage points. The Pastis-only blend also lost to the always-absent forecast on both measures.

The paired difference in panel Brier between the blend and Claude was −0.0232 (95% prompt-bootstrap interval −0.0339 to −0.0135). Between the blend and history alone it was −0.0005 (−0.0090 to +0.0086). These intervals resample questions within the five intents. They describe this previously inspected sample.

**Product decision.** Keep intent history as a benchmark for the unchanged-site simulator. Leave the blended score experimental. The halfway blend mechanically halves any change in the raw simulated rate while the historical rate stays fixed. These results cannot establish which page edit will work. Evaluate new retrieval changes against both raw Claude and the historical benchmark on new questions.

Run `python3 cache/real/pastis-replication/intent-calibration/score.py` from the repository root. The calculation uses only committed answer records and Python's standard library. [Protocol](protocol.md) · [Exact scores and denominators](results.json)

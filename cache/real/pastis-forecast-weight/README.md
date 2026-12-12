# Learned Pastis baseline forecast

**Keep this research-only.** The fitted simulator weight was **0.223323** across the 11 venues. On the previously examined PR #35 cohort, shrinking more toward history brought Pastis mean bias closer to zero, while both Brier and MAE point estimates worsened against the fixed blend. The learned forecast improved panel Brier over raw Haiku, history and always absent, while panel MAE worsened against raw Haiku. Coverage and mean-bias equivalence fell short. On 30 new questions, the fixed blend also outperformed the learned weight. Both arms fell below the coverage threshold.

The [protocol](protocol.md) and [original input hashes](inputs.json) were committed at `9c559d2` on 2026-12-12 at 22:17:26 UTC, before fitting. The [exact coefficient and full-history priors](coefficient.json) were fitted at 22:18:22 UTC from the 40 original questions (112/120 scorable Haiku runs, 120/120 Google) with whole-question exclusions for training priors. The nonzero fit denominator required no fallback. Code, inference, coefficient and scoring rules were in Git at `9a7bdec` at 22:18:40 UTC, before opening discovery outcomes. The [retrospective replay](retrospective.json) was scored on December 12 at 22:18 UTC. [SHA-256 checksums](artifacts.sha256) cover the frozen artifacts and replay.

## Fresh validation on the standard retrieval arm

We froze the model coefficient and scoring code before evaluating the discovery cohort. The [exact forecasts](discovery-forecast-seal.json) for all 30 questions and 11 venues were committed before the analyst opened the Google outcomes. The final [prospective score](prospective.json) uses the standard retrieval arm in the [discovery packet](../pastis-discovery-validation/README.md). All 330 probabilities or abstentions reproduced from the final public labels.

| Forecast on 23 paired questions | Pastis mean bias | 90% interval | Equivalence p | Pastis Brier | Eleven-venue Brier |
| --- | ---: | ---: | ---: | ---: | ---: |
| Raw Haiku | −1.45 pp | −3.94 to +1.04 pp | .0114 | .01449 | .04084 |
| Fixed 50:50 | +4.23 pp | +1.37 to +7.08 pp | .3227 | .01751 | .03241 |
| Learned weight | +7.76 pp | +3.93 to +11.60 pp | .8853 | .02667 | .03711 |
| Intent history alone | +9.90 pp | +5.26 to +14.54 pp | .9583 | .03552 | .04362 |

Google answered 90/90 runs. Haiku produced scorable answers on 56/90, covering 23/30 questions. Pastis appeared on two Google-positive questions across the collection. Raw Haiku mentioned it on zero. A constant prediction of absence gives exactly the same Pastis score as raw Haiku. The learned weight increased panel Brier by .00470 versus the fixed blend (90% question-bootstrap interval +.00042 to +.00843) and increased Pastis MAE from 5.78 to 8.38 percentage points. Among the 14 complete questions its mean bias was +7.92 pp (p = .8512). Keep the fixed blend as the research comparator. These results concern unchanged pages in one neighborhood.

## Retrospective PR #35 cohort

The table uses the same 29 paired questions for all models. Google scored 90/90 runs and standard Haiku scored 80/90, with eight no-answers and two errors. Pairing covered 29/30 questions. The 95% simulator run-coverage requirement failed. MAE and bias are in percentage points. The paired t-TOST uses the original ±5 pp bounds, with no model establishing equivalence.

| Forecast | Pastis MAE | Pastis Brier | Pastis bias (90% CI) | TOST p | Panel MAE | Panel Brier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Raw Haiku | 10.34 | 0.10345 | −3.45 (−11.58, +4.68) | .374 | 7.05 | 0.06975 |
| Fixed 50:50 | 12.61 | 0.08360 | −1.31 (−8.14, +5.51) | .183 | 8.17 | 0.05608 |
| Learned | 13.82 | 0.08498 | −0.18 (−7.12, +6.77) | .124 | 9.68 | 0.05871 |
| History alone | 14.88 | 0.09470 | +0.82 (−6.81, +8.45) | .180 | 10.82 | 0.06448 |
| Always absent | 10.34 | 0.10345 | −10.34 (−17.85, −2.84) | .882 | 7.42 | 0.07419 |

Paired 90% question-cluster bootstrap intervals use the frozen fit. Positive deltas mean greater loss for the learned model. All paired contrasts, including always absent and complete cases, are in the replay JSON.

| Learned minus | Pastis ΔMAE (90% CI) | Pastis ΔBrier (90% CI) | Panel ΔMAE (90% CI) | Panel ΔBrier (90% CI) |
| --- | ---: | ---: | ---: | ---: |
| Raw Haiku | +3.48 (−2.59, +9.04) | −.01847 (−.07603, +.02652) | +2.62 (+1.33, +3.85) | −.01104 (−.02148, −.00131) |
| Fixed 50:50 | +1.21 (−1.17, +3.33) | +.00138 (−.01659, +.01731) | +1.50 (+0.96, +2.03) | +.00263 (−.00111, +.00627) |
| History alone | −1.06 (−2.39, +0.32) | −.00972 (−.02040, −.00043) | −1.15 (−1.59, −0.72) | −.00577 (−.00890, −.00301) |

On 23 complete cases, learned Pastis bias was −3.88 pp (90% CI −12.01 to +4.24, TOST p=.408). Pastis Brier was .09910 learned, .08856 fixed and .08696 raw. Panel Brier was .06119 learned, .05939 fixed and .07115 raw. Learned MAE remained higher than fixed and raw on Pastis and the panel. Separately, history alone over all 30 Google-scorable questions had Pastis MAE 14.43 pp / Brier .09155 and panel MAE 10.62 pp / Brier .06265.

Raw Haiku detected 1/6 Google-positive Pastis questions and had 1/24 false positives. The single question without a simulator forecast was Google-negative for all 11 venues. On the matched set at probability ≥1/3, raw, fixed and learned each detected 1/6 Pastis positives, with 1/23, 1/23 and 0/23 false positives respectively. Across 44 positive and 275 negative venue–question pairs, their hits were 11, 9 and 10, with 5, 3 and 3 false positives. The six Pastis positives leave recall uncertain.

The prediction estimates Google AI Mode mention probability for unchanged-site queries, conditional on scorable Haiku output. Real mentions come from the separate Google audit. The learned model abstains when all three Haiku runs fail, and history remains separately available. At fixed coverage and prior, a simulated ten-point change after an edit moves the learned prediction by 2.23 pp at 3/3 coverage, 1.49 at 2/3, and 0.74 at 1/3. A coverage change itself can also shift the forecast. These are formula responses to simulated edits. Post-edit lift is unmeasured.

## Replay and score the final discovery export

Run from the repository root using Python 3.9+ and the standard library. The prospective command reads the existing discovery label export in place. The script checks the preregistered prompt and protocol hashes, validates all 90 explicit slot labels, rejects overlapping prompts and reads only `google` and `baseline` from each observation. Use the final collection's export and its receipt, including any failures, after discovery collection closes.

```sh
forecast=cache/real/pastis-forecast-weight
python3 -B -m unittest discover -s "$forecast"
python3 -B "$forecast/score.py" retrospective | diff - "$forecast/retrospective.json"

discovery_checkout=$(git rev-parse --show-toplevel)
discovery_rel=cache/real/pastis-discovery-validation
discovery="$discovery_checkout/$discovery_rel"
receipt_sha=$(jq -er '.observations_sha256' "$discovery/collection-manifest.json")
source_commit=$(git -C "$discovery_checkout" log -1 --format=%H -- "$discovery_rel/observations.json")
python3 -B "$forecast/score.py" prospective "$discovery" "$discovery/observations.json" \
  --sha256 "$receipt_sha" --source-commit "$source_commit" > "$forecast/prospective.json"
```

The [discovery manifest](../pastis-discovery-validation/collection-manifest.json) records the prediction seal and capture times. The scored export comes from commit `8101d83`. The source commit and receipt hash identify the public labels without copying raw captures or snapshots. The prospective output includes the original 95% coverage and equivalence checks, standalone history, complete-case sensitivity, question-cluster intervals, detection counts and the deployment gates. The workflow issues zero provider calls.

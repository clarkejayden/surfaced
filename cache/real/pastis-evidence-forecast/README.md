# Offline evidence forecast

**Decision. Keep the model research-only.** Across the 23 paired fresh questions, panel Brier was 0.03238 for the evidence forecast and 0.03241 for the original fixed 50/50 blend. The paired difference was −0.00003 (90% interval −0.00127 to +0.00076). The difference against a refitted same-data intercept-only control was −0.00052 (−0.00162 to +0.00012). The held-out results do not establish a panel Brier benefit over either comparator, or a benefit attributable to evidence. Against fixed 50/50, Pastis Brier and both MAEs increased. The deployed forecast is unchanged.

## Held-out results

All measures use the same paired questions. MAE and bias are in percentage points. Brier averages individual scorable Google answers, then weights each venue and question equally.

| Forecast | Pastis bias | Pastis MAE | Pastis Brier | Panel bias | Panel MAE | Panel Brier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Evidence candidate | +4.74 | 6.24 | .01805 | +2.81 | 7.49 | .03238 |
| Refitted no-evidence control | +4.81 | 6.29 | .01817 | +2.81 | 7.57 | .03290 |
| Fixed 50/50 | +4.23 | 5.78 | .01751 | +2.23 | 7.06 | .03241 |
| Raw standard Haiku | −1.45 | 1.45 | .01449 | −1.71 | 4.08 | .04084 |
| Intent history | +9.90 | 10.12 | .03552 | +6.17 | 10.56 | .04362 |

Candidate minus fixed Pastis Brier was +.00053 (paired 90% interval +.00017 to +.00089). Pastis MAE increased +0.45 pp (+0.35 to +0.52) and panel MAE increased +0.42 pp (+0.33 to +0.49). Against the refitted control, the Pastis Brier difference was −.00013 (−.00022 to −.00004), a small secondary improvement on a mostly negative target sample. The control itself had higher losses than fixed 50/50. The candidate's 14-question complete-case panel Brier difference against fixed 50/50 was −.00042 (−.00245 to +.00078), with no Pastis-positive questions in that subset. The result file includes all paired question-cluster intervals, complete-case metrics and per-venue discrimination.

The original ±5 pp Pastis paired t-TOST at alpha .05 gave candidate bias +4.74 pp (90% CI +1.87 to +7.61, p=.4385). Fixed bias was +4.23 pp (90% CI +1.37 to +7.08, p=.3227), and the control was +4.81 pp (90% CI +1.92 to +7.69, p=.4544). Raw Haiku's bias passed the nominal test (p=.0114, 90% CI −3.94 to +1.04) but failed the coverage guardrail and missed the only paired positive. Google scored 90/90, standard Haiku scored 56/90 (32 no-answer, two errors), and only 23/30 questions paired. The threshold was 86/90 per arm and 29/30 paired. Seven questions used the locked history-offset fallback outside the comparison, including one of the two Pastis-positive questions. The candidate, fixed blend, control and history had the same Pastis AUC (.886) on one positive and 22 negatives, so the apparent ranking conveys little about recall. Raw had zero hits and zero false positives, with AUC .500. Three panel venues had zero fresh Google-positive questions. The enriched 30-positive Pastis gate was out of reach.

## Freeze and inputs

This was a blinded exploratory comparison using the separately registered discovery cohort while its reference acquisition was already underway. The protocol and input hashes were committed at `b8388a6`. The extractor and numerical rules were committed through `15fbe96` before fitting. All 330 probabilities and the two coefficient vectors were committed at `36d9eab` before the new public labels were opened in this worktree. Prediction SHA-256 is recorded in the scorer and result. The public Google/standard-baseline packet came from discovery commit `8101d83`. Scoring checks its published observation hash, the originally sealed baseline label hashes for all questions, the source seal and the fixed panel. The forecast reads no fresh reference data. [Protocol](protocol.md) · [Input hashes](inputs.json) · [Prediction lock](predictions.json) · [Full results](results.json)

Both learned arms had access to 30 #35 questions with 29 usable pairs (319 equally weighted cells). The fixed 50/50 blend has no fitted adjustment on #35. All use the same disjoint 40-question intent prior where applicable. From #35 the coefficients were +.05145 for intercept, +.45824 for organic rank, −.00280 for local rank and +.02178 for corroborating publisher prose. The control intercept was +.06389. Organic/local/body hit counts were 14/19/3 training cells and 9/6/1 fresh cells. All 30 fresh ordinary searches completed, with 213 organic, 63 local and 82 fetched publisher snapshots. The strict body-prose filter found usable prose in 38 publisher snapshots, and a panel-venue hit in only one fresh cell. The parser uses visible complete prose lines and registered names or aliases. It can miss legitimate linked or truncated mentions, and owner exclusion depends on the venue's registered domains.

#35 supplied six Pastis-positive training questions, twelve for Chelsea Market, and zero to six per remaining venue. With sparse positive cells, narrow geography and the equal-intent prompt mix, estimates can change across neighborhoods, businesses, questions or retrieval dates. This experiment forecasts mentions of the same venues for an unchanged site. It does not estimate changes from editing a site.

## Offline replay

Run from the repository root with Python 3. Use the original #35 worktree and the discovery worktree, or local copies of the same paths and SHA-verified inputs. Frozen source replay additionally needs the matching private `ordinary/` and `pages/` capture files enumerated by the two evidence seals. Their URLs, bodies and API envelopes stay in those local caches. Scoring only needs the committed numeric lock plus the public discovery packet. The commands make no network or model calls.

```sh
experiment=cache/real/pastis-evidence-forecast
history="$HOME/.codex/worktrees/claude-validation/surfaced"
discovery="$HOME/.codex/worktrees/discovery-validation/surfaced"
scratch="$(mktemp -d)"

python3 -B "$experiment/forecast.py" \
  --training-root "$history" --holdout-root "$discovery" \
  --output "$scratch/predictions.json"
cmp "$scratch/predictions.json" "$experiment/predictions.json"

python3 -B "$experiment/score.py" \
  --packet "$discovery/cache/real/pastis-discovery-validation" \
  > "$scratch/results.json"
cmp "$scratch/results.json" "$experiment/results.json"
python3 -B "$experiment/test_forecast.py"
```

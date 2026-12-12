# Exploratory publisher excerpt replay

The rule found more descriptive publisher passages naming Google-recommended venues, but it recovered zero additional Pastis recommendations. Pastis raw and calibrated scores were identical on the 27 common prompts. Candidate scorable coverage fell from 80/90 to 74/90, and both arms fell short of the coverage and equivalence gates. The result leaves the existing simulator default in place.

This replay uses the observed PR #35 cohort rather than a fresh validation set. Commit `91ace8b` froze [the rule and analysis protocol](protocol.md) before scoring. The comparison used the same 30 prompts, 11 venues, source IDs, ranks, search snippets, local cards, model, request settings, seed and source orders. The treatment changed 88 of 89 attached publisher excerpts across all 30 prompts. It applied the same per-page character budgets, while complete-passage selection used 152,511 of the baseline's 213,324 UTF-16 units. This comparison includes that change in actual evidence length. The largest archived body contained 123,845 units. No String calls were made. The generator comparison is with archived observations from an earlier collection window, so provider variation is possible.

## Where the venue names appeared

A positive prompt–venue pair appeared in visible Google AI Mode prose in at least one of the three archived runs. The remaining pairs define false inclusions. These are lexical source matches. Snippets, local cards, page headings and navigation can contain venue names without a publisher recommendation.

| Evidence counted | Panel positives / 44 | Panel false inclusions / 286 | Pastis positives / 6 | Pastis false inclusions / 24 |
| --- | ---: | ---: | ---: | ---: |
| Baseline, all supplied text | 17 | 18 | 2 | 5 |
| Candidate, all supplied text | 18 | 18 | 2 | 5 |
| Inherited search snippets and local cards | 16 | 16 | 2 | 4 |
| Baseline publisher prose | 3 | 2 | 0 | 1 |
| Candidate publisher prose | 6 | 3 | 1 | 1 |
| Full available publisher prose | 6 | 4 | 1 | 1 |
| Full page text plus inherited search evidence | 21 | 25 | 3 | 5 |

The one new Pastis prose match was on a prompt whose inherited evidence already named it. One additional positive prompt, `validation1.quick_lunch.3`, had a Pastis string match in full cleaned page text. Three of the six positive prompts still lacked a Pastis match even with full page text and inherited search evidence. Full page text includes nonprose and gives a lexical ceiling for this diagnostic.

## Paired Haiku results

Google returned scorable prose in 90/90 runs. Baseline returned 80 scorable results, eight abstentions and two invalid outputs. Candidate returned 74 scorable results, 15 abstentions and one invalid output. All 90 scheduled candidate slots obtained provider responses, with six extra transport attempts. The baseline was scorable on 29 prompts and the candidate on 27. All forecast comparisons below use the 27 common prompts, with each arm using its own scorable repeats. PR #35 used 29 prompts for its standalone numbers.

| Forecast | Pastis MAE, pp | Pastis Brier | Panel MAE, pp, baseline → candidate | Panel Brier, baseline → candidate | Target ±5 pp TOST p |
| --- | ---: | ---: | ---: | ---: | ---: |
| Raw Haiku | 11.11 in both | 0.1111 in both | 7.24 → 7.07 | 0.07155 → 0.06846 | 0.40136 in both |
| Fixed 50:50 calibration | 12.82 in both | 0.0891 in both | 8.28 → 8.31 | 0.05717 → 0.05648 | 0.25469 in both |

Mean target bias and t-based 90% CI were −3.70 pp [−12.46, +5.06] raw and −2.14 pp [−9.43, +5.15] calibrated for both arms. Each panel MAE and Brier delta had a 90% prompt-cluster bootstrap interval spanning zero. Across the 71 shared scorable slots on 26 prompts, raw panel MAE was 7.11 pp in both arms and calibrated panel MAE rose from 8.51 to 8.62 pp. The 22 complete prompts also had equal raw MAE and higher candidate calibrated MAE. Both sensitivities retained identical target scores.

On all 30 planned prompts, both arms detected 1/6 Google-positive Pastis prompts and mentioned Pastis on 1/24 Google-negative prompts. The baseline had one entirely unscorable negative prompt and the candidate had three. On common support, explicit panel recommendations covered 9/40 positive pairs in both arms, with 4 → 5 spurious pairs out of 257. Counting the full rendered answer, including evidence quotes, changes that to 9 → 10 hits and 5 → 5 spurious pairs. At the fixed calibrated threshold of 0.5, both arms detected 1/6 positive Pastis prompts and had 1/21 spurious Pastis prompts. Panel hits fell 7/40 → 4/40 with 2/257 spurious pairs in each arm.

The citation audit kept only explicit recommended names with a name match in the exact cited descriptive publisher passage. Under that audit, panel positive coverage was 1/40 → 3/40 and spurious pairs were 1/257 → 2/257. Pastis positive coverage was 0/6 → 1/6, and spurious pairs held at 1/21. Across all scorable runs, 5 of 32 baseline explicit panel recommendations and 10 of 26 candidate recommendations passed the citation audit. The audit also excludes local cards and search snippets from publisher support. The primary benchmark retains the original prose labels and abstention handling.

## How much Google itself varied

The [fast audits in PR #39](../../exports/pastis/BATCHES.md) cover the same ten prompt IDs. The 21:56 UTC export reproduces the morning run-0 answer text exactly on all ten. The 22:02 UTC export contains ten fresh answers. Comparing the first venue ID in each export’s ordered list, five questions kept the same first pick and five changed. Pastis appeared on one question in the morning and two in the fresh check. The added appearance was on the vegetarian group-dinner query.

These are two captures per question, with place cards included in the audit’s lists. They give the demo a concrete example of natural variation. The 30-question simulator experiment above measures visible prose on a different question set, and this recheck alone cannot attribute a visibility change to an edit.

## Reproduce

The public replay uses Python's standard library and runs without a key, raw page text, archived replies or a network connection.

```sh
python3 cache/real/pastis-intent-excerpts/score.py --verify
```

[Results](results.json) include per-prompt forecasts and errors, source matches and common-support sensitivities. [Diagnostics](diagnostics.json) contain panel-only slot labels, status reasons, citation audit labels and hashed request and response receipts. [The source manifest](source-manifest.json) contains capture and excerpt hashes with selected line and fragment coordinates. Actual IDs, raw provider response bodies and the frozen candidate stay in ignored `cache/raw/pastis-intent-excerpts/`.

With the original private archive and the existing local candidate capture, verify both arms without provider calls. Set `PASTIS_ARCHIVE` to the original PR #35 capture directory. The candidate cache is local to this worktree.

```sh
node --import tsx cache/real/pastis-intent-excerpts/prepare.ts verify
node --import tsx cache/real/pastis-intent-excerpts/haiku.ts replay
node --import tsx cache/real/pastis-intent-excerpts/diagnose.ts verify
node --import tsx --test cache/real/pastis-intent-excerpts/excerpt.test.ts
```

For a fresh authorized collection in an empty ignored candidate directory, `prepare.ts freeze` writes the candidate and `haiku.ts collect` makes paid requests. Start with the workspace's locked dependencies and `mkdir -p cache/raw`. Use only the project helper and unset ambient credentials or routing overrides. The collector refuses to overwrite an existing run receipt.

```sh
node --import tsx cache/real/pastis-intent-excerpts/prepare.ts freeze
env -u ANTHROPIC_API_KEY -u ANTHROPIC_WORKSPACE_ID -u ANTHROPIC_BASE_URL \
  python3 cache/real/pastis-places-paired/with-key.py \
  node --import tsx cache/real/pastis-intent-excerpts/haiku.ts collect
node --import tsx cache/real/pastis-intent-excerpts/diagnose.ts export
python3 cache/real/pastis-intent-excerpts/score.py --write
```

When project credentials or the endpoint are unavailable, the deterministic audit can still run after freezing and `diagnose.ts export` marks candidate slots missing if no collection was sealed.

# Pastis Test a change replay

The FAQ did not improve the primary dashboard metric. The simulator named Pastis in **22/26 scorable unchanged answers**, **22/28 with the FAQ** and **26/30 with the footer**. The dashboard returned **−6 points** for the FAQ and **+2 points** for the footer. The held-out footer moved more than the FAQ, so the experiment does not support a positive lift claim.

## Results

Rows match by fixture question ID and zero-based run. Pairwise scores require a scorable unchanged answer and a scorable answer in the corresponding edit. Triplet scores use the same rows for all three arms. The shared scorer measures canonical Pastis mentions. Points below are percentage points.

| Scope | Scorable rows | Unchanged → FAQ | FAQ change | Unchanged → footer | Footer change |
| --- | --- | --- | ---: | --- | ---: |
| All 10 questions | Per arm | 22/26 (84.6%) → 22/28 (78.6%) | −6.0 | 22/26 (84.6%) → 26/30 (86.7%) | +2.1 |
| All 10 questions | Matched pairs | 21/24 → 20/24 | −4.2 | 22/26 → 24/26 | +7.7 |
| All 10 questions | Matched triplets | 21/24 → 20/24 | −4.2 | 21/24 → 23/24 | +8.3 |
| Four holdout questions | Per arm | 7/10 (70.0%) → 10/12 (83.3%) | +13.3 | 7/10 (70.0%) → 11/12 (91.7%) | +21.7 |
| Four holdout questions | Matched pairs and triplets | 7/10 → 8/10 | +10.0 | 7/10 → 9/10 | +20.0 |

The unchanged arm had two validation errors and two abstentions. The FAQ had zero errors and two abstentions. The footer had zero errors and zero abstentions. Both errors were on holdout questions. All four abstentions were on tuning questions. [Results JSON](results.json) includes per-split coverage, rates, 2,000 question-bootstrap resamples via [lift.ts](../../../src/fixes/lift.ts), and the failed held-out lift verdict. The matched holdout 95% ranges were 0.0 to +27.3 points for the FAQ and 0.0 to +54.5 for the footer.

Two examples from the [recorded answers](answers.json):

- On the third group dinner run, all three arms named Pastis. The FAQ arm cited the new passage about flexible space for up to 50 guests. Both other arms cited the existing group dining passage.
- On the third late drinks run, unchanged named only Brass Monkey. The FAQ named only Pastis, and the footer named both. Both Pastis mentions cited the unchanged brasserie introduction. The change on this question accounts for the held-out matched FAQ lift and footer movement.

## Replay

From the repository root with dependencies installed, run:

```sh
node --import tsx cache/real/pastis-paired-edit/replay.mjs
node --import tsx cache/real/pastis-paired-edit/replay.mjs --new-edit
```

The script creates a fresh private cache, restores 88 exact validated generations, clears provider credentials, denies outbound transport and sets `CACHE_ONLY=1`. It calls the existing `testChange` and verifies both dashboard responses and all scores against the recorded results. The original two validation errors appear as two deliberate cache misses and retain the same scoring coverage. The second command checks that a new edit produces 30 misses and a null lift. On macOS, the replay also passed with `sandbox-exec -p '(version 1) (allow default) (deny network-outbound)'` and a clean environment.

To open the local dashboard after building the web assets:

```sh
npm run build:web
node --import tsx cache/real/pastis-paired-edit/replay.mjs --dashboard
```

Open `http://localhost:8888/?report=pastis`, go to **Fixes**, then paste the exact [FAQ](edit.md) or [footer](control.md) into **Test a change**. Run the two texts separately. Chromium verified both submissions using the local dashboard and its normal API route. The headline uses the server’s rounded percentage-point change. An edit with no scorable answers displays an insufficient-evidence message. This is a local replay.

## Provenance and limits

[Pre-run plan](plan.json) pins the inputs, append texts, metric and budget. The FAQ restates the frozen first-party homepage’s group dining, booking link and contact details. No owner approval was obtained and no website change was published. The footer is byte-equivalent to Jayden’s `footerControl` and the existing modified fixture. The default `claude-haiku-5-5` Google-target adapter answered ten questions with three seeded runs per question (seed 19). The homepage is already in every context. The fixture measures conditional simulated mentions, and no live retrieval or ranking inference follows from it.

The final comparison uses the first 30 provider responses per arm. The first pass accidentally sought two repeats of invalid unchanged outputs and hit the request cap before reaching the last two footer inputs. The repeats were excluded by the original input keys and only the two unsent footer requests were recovered. In total, 92 requests returned HTTP 200 with no transport retries. The 88 validated exact generations include four abstentions. The run report records 128,870 input and 47,783 output tokens across both passes. [Run metadata](run.json) · [Generation cache](generations.json)

Kian’s committed raw visibility export has 150 Google AI Mode rows. Jayden’s separate 2b evaluation has nine manually captured ChatGPT factual answers on main (`87d6ea9`) and nine more in the team PDF transcription on `origin/claude/project-thread-uz2ihb` (`b1c2067`). Those questions are about a named business and cannot supply matched visibility observations for this fixture. [Factual QA records](../../../eval/businesses/pastis/answers.json)

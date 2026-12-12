# Surfaced 2a · Official restaurant evidence pilot

The evidence gate tied the raw Claude Haiku baseline on the primary comparison. The raw-versus-gated comparison, which retains the sole Google Pastis-positive repeat, favored raw evidence by 0.30 percentage points of mean absolute error. Keep the gate research-only. These ten previously inspected queries cannot establish accuracy on new queries or forecast edit lift.

## Paired results

Each cell below uses the same 27 confirmed Google and Haiku slots across all three arms. All ten questions contribute equally across the same 11 venues, yielding 110 mention-rate cells and 297 binary Google observations. Google mentioned a panel venue in 21 of those 297 observations. The original PR #24 comparison used 29 matched slots. Its scores differ because this table also requires a confirmed gated answer.

| Arm | Confirmed out of 30 | Panel mention-rate MAE | Panel Brier |
| --- | ---: | ---: | ---: |
| Raw frozen evidence | 30 | 8.33 pp | 0.0813 |
| Bare Places listings | 29 | 9.55 pp | 0.0955 |
| Gated official passages | 28 | 8.33 pp | 0.0813 |
| Intent-history benchmark | — | 9.04 pp | 0.0618 |

Brier scores compare the simulated per-question venue rate against each confirmed binary Google repeat, averaging first within each question and venue. The history benchmark estimates the venue rate from the other three frozen questions per intent, using nine Google observations per intent. It achieves the lowest Brier score here. The complete-question sensitivity, covering 8 questions and 24 slots, gives 7.58 pp for raw and gated and 7.95 pp for bare listings. On the three changed questions alone, the six common slots give raw and gated 14.65 pp and bare listings 18.69 pp.

Raw versus gated on their 28 confirmed paired slots gives MAE **8.48 → 8.79 pp** and Brier **0.0828 → 0.0859**. Bare listings had one abstention and gated had two. The main four-way intersection omits the only Google Pastis-positive repeat because bare listings abstained there. Pastis matched run mentions were 0/27 Google, 3/27 raw, 5/27 bare and 3/27 gated. Across all confirmed answers they were 1/30, 3/30, 5/29 and 3/28 respectively. In the raw-versus-gated comparison both arms miss the one Google-positive question and include Pastis on 1/9 Google-negative questions. With one positive question, a single outcome changes recall by 100 percentage points.

## Retrieval coverage

For “where can six friends share plates for dinner in Meatpacking,” Google named Pastis on one of three runs. The independent Places search ranked Serafina first, The Living Room second and Pastis third. The two-site cutoff excluded Pastis before its page could be reviewed. On the anniversary-dinner question, Pastis ranked second, its page qualified, and both the original and gated simulations recommended it on all three runs. Google omitted it on all three. A wider candidate pool addresses the first miss, but a qualifying passage alone does not explain which venue Google chooses. [Frozen Places order](../pastis-places-paired/retrieval.json) · [Original Google answers](../pastis-replication/real.json)

- The first two ranks yielded 19 candidate slots across ten queries. One candidate lacked a website and one capture returned only one candidate. The 18 candidate slots with eligible sites shared 17 unique listing URLs. Eight additional distinct same-host URLs were discovered. Two follow-ups hit the fetch cap.
- String returned text for 23/25 unique planned URLs and 24 page/query instances. Three unique pages passed review, **3/23 fetched** or **3/25 planned**. The URLs with sufficient support represent the anniversary setting, the first-date setting and a group dinner venue. The other seven queries abstained from adding evidence.
- The three changed queries used nine new Haiku requests. The other 21 slots reuse the exact raw answers. Both 30-slot controls replay from the PR #24 request caches. Earlier tool-runner errors lost the first 17 responses before persistence. The 23 retained acquisitions bring the total to 40 String fetch attempts. The retrieval receipt records both counts.
- The results include thin rendering, generic chain pages, missing prices and service details, and candidate sites identifying a different neighborhood. Same-host link selection can land on a chainwide page before a more specific branch link. The String adapter did not expose the final redirect destination, so page identity was reviewed from the returned visible content. Rejections are evidence abstentions. Venue attendance, actual wait times and inventory were outside this pilot.

[Protocol](protocol.md) · [Retrieval receipt](retrieval.json) · [Gated panel labels](observations.json) · [Scored results](results.json) · [PR #24 controls](../pastis-places-paired/README.md)

## Replay from Git

From the repository root, run `python3 -B cache/real/pastis-evidence-gated/score.py`. It joins the gated panel labels to the PR #24 controls and sealed Google history, checks the primary MAE against the published scorer, and emits the checked-in `results.json`. This replay needs only checked-in data. The receipt contains URLs, hashes and review reasons. Page bodies, reviewed passages and raw Haiku answers are private ignored inputs.

To replay the actual requests on the collection machine, set `ORIGINAL_PRIVATE_DIR` to the original Pastis replication's raw directory and run the following. Both control request caches, private evidence and gated cache must be present.

```sh
python3 -B cache/real/pastis-evidence-gated/retrieve.py freeze
node --import tsx cache/real/pastis-evidence-gated/run.ts replay "$ORIGINAL_PRIVATE_DIR"
python3 -B cache/real/pastis-evidence-gated/score.py | diff - cache/real/pastis-evidence-gated/results.json
```

## Retrieve for a new research query

Capture independently ranked Places results with the signed-in String `web_access_search` tool using `searchType: "places"`. Keep the original query and its ranked `places` array in a private JSON capture. Add a unique `id` and an `intent` of `cheap_eats`, `date_night`, `drinks`, `group_dinner` or `quick_lunch`. Each ranked row can contain `name` and `url`. The example uses a capture named `new-query.json`.

```sh
umask 077
pilot=cache/real/pastis-evidence-gated
capture=cache/raw/pastis-evidence-gated/new-query.json
node --import tsx "$pilot/acquire.ts" initial 2 --capture "$capture"
node --import tsx "$pilot/acquire.ts" follow 2 --capture "$capture"
python3 -B "$pilot/retrieve.py" review --capture "$capture" > cache/raw/pastis-evidence-gated/new-query-pages.json
```

Review each successful page against the exact query and the official local branch. Save one record per successful page/query/rank in private `cache/raw/pastis-evidence-gated/new-query-review.json`, using the `query`, `rank` and `url` from review output, a short `reason`, and a `passage` only if qualified. Leave `passage` absent or empty to abstain. Keep the passage a contiguous extract with 5–40 words and a maximum of 320 characters. The freezer checks it against the cached page after whitespace folding and writes private `new-query-evidence.json` and `new-query-retrieval.json`. An empty evidence array means reuse the original request. The new-query workflow ends at local evidence retrieval.

```sh
python3 -B "$pilot/retrieve.py" freeze --capture "$capture"
```

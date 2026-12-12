# Exact-question independent evidence for Surfaced 2A

**Keep the existing simulator.** On 60 archived unbranded Meatpacking questions, the new retrieval policy supplied zero qualifying venue passages. Both inputs named Pastis on 2 of 8 Google-positive questions and 6 of 52 Google-negative questions. Across eleven venues the candidate lost one positive source match. The preselected gate closed the prospective pilot. Incremental String and Claude spend was $0.

## What changed

The comparator is each question’s original frozen #35-style evidence. The candidate uses the same ordinary String question, location, language, eight organic positions, three local-card positions, three-page ceiling and source order. It allocates a page slot to the exact question’s independently returned listing website when possible. Its remaining candidates come from eligible ordinary ranked URLs. The plan is fixed before looking for bytes. Shared intent searches, Google AI Mode material and the scoring registry play no role in retrieval. The signed String captures and resolved plans are hash-checked. The two cohorts are historical, team-authored, equally weighted questions from one neighborhood.

A passage needs a named subject making a concrete claim, a corroborated venue heading governing a nearby affirmative description or field, or a named menu entry on an identified local official site. The extractor returns the visible wording, feature, venue, line and attribution method. A passage can support a single feature of a compound question. The fixed feature vocabulary covers the study prompts. An unfamiliar feature can produce an abstention. Each source slot keeps its original citation position. An accepted official-page passage would replace its card slot and cite the official URL. Original search snippets and untreated cards still carry lexical venue matches.

The candidate can retain a baseline excerpt on a planned organic URL. Reallocating the other page slots removes their old excerpts, even when the new URL has no cached body. This is why 59 inputs changed with zero passages selected. The number of source slots was 592 in each arm. The candidate used 106,691 of the control’s 406,092 page-text characters across all questions. The acquisition limits were held fixed and the actual amount of text differed.

The earlier exact Places experiment fetched cards and its follow-up checked official sites for the first two Places ranks. The earlier intent-excerpt replay reprioritized prose on original pages. The cross-query passage experiment pooled pages and place names across different questions and documented three venue-association errors among five additions. This experiment tests exact-query allocation and attribution. [Places comparison](../pastis-places-paired/README.md) · [Official-site comparison](../pastis-evidence-gated/README.md) · [Intent excerpts](../pastis-intent-excerpts/README.md) · [Cross-query passages](../pastis-passage-discovery/README.md)

## Sources against Google AI Mode

A reference positive means the archived visible Google text mentioned the venue in at least one confirmed repeat. Each question had three confirmed Google results, covering 180/180 slots. Each table cell counts a venue name appearing anywhere in the supplied simulator evidence, including inherited snippets and cards. False inclusion means name presence on a reference-negative question. These counts do not establish that a publisher supported a recommendation.

| Cohort | Pastis positives, control → candidate | Pastis false inclusions | Panel positives, control → candidate | Panel false inclusions |
| --- | ---: | ---: | ---: | ---: |
| #35 validation, 30 questions | 2 → 2 / 6 | 5 → 5 / 24 | 17 → 16 / 44 | 18 → 18 / 286 |
| Discovery, 30 questions | 0 → 0 / 2 | 1 → 1 / 28 | 5 → 5 / 21 | 10 → 10 / 309 |
| **Combined** | **2 → 2 / 8** | **6 → 6 / 52** | **22 → 21 / 65** | **28 → 28 / 595** |

The lost match was Chelsea Market on the cheap-dumplings question, which names the market as a landmark. A post-hoc check removes the four panel cells explicitly naming that landmark in the customer question. Both arms then covered 18/61 positive cells and 28/595 negative cells. The primary gate required a new passage-bound Pastis hit and a net gain in positive panel pairs. Both failed. [Frozen protocol](protocol.md) · [Full scores](results.json)

## Available evidence and missingness

Counts here are question–URL slots. The same page may serve multiple exact questions.

| Primary channel | Planned | Usable captured body | Missing bytes | Recorded fetch failure | Passages accepted |
| --- | ---: | ---: | ---: | ---: | ---: |
| Organic result | 77 | 46 | 30 | 1 | 0 |
| Official URL from ordinary local card | 85 | 24 | 61 | 0 | 0 |
| **Total** | **162** | **70** | **91** | **1** | **0** |

Eleven questions returned fewer than three eligible distinct destinations. Fifty-one questions had at least one uncaptured URL, and 17 had no usable primary body. Reusing an earlier verified official-site archive by exact destination supplied all 24 official page instances. The 70 available bodies included descriptive prose naming Pastis on 0/8 positive and 2/52 negative questions, and panel venues on 6/65 positive and 9/595 negative pairs. This lexical diagnostic uses the earlier publisher-prose cleaner, which can omit genuine information. The test cannot establish what uncaptured pages contained.

Three offline checks clarify the result.

- Applying the identical passage rule at the original page positions yielded zero selections across 52 eligible page instances. Of the 173 original positions, 120 were on excluded hosts and one fetch failed. All 60 resulting model inputs exactly matched the original inputs. Searching for attributable complete claims in the eligible exact-result snippets also yielded zero.
- After the gate closed, three older ordinary-search archives supplied one recoverable partial excerpt for the 92 missing or failed slots. Existing official roots exposed 16 same-host links in categories relevant to those questions. Seven had archived full bytes. Neither route yielded a passage. These diagnostics did not alter the primary plan or gate. [Fallback counts](fallback.json)
- The separate historical exact-Places/official-site pilot had real positive controls. Its original verifier reproduced all three accepted literal passages and 21 rejected page/question decisions across ten different questions. Its archived model comparison also replayed. On 28 matched runs the eleven-venue mean absolute error was 8.48% for its baseline and 8.79% for its official-passage arm. Those cases belong to that earlier study. [Official-site results](../pastis-evidence-gated/results.json)

## Actual model outcomes

The existing Haiku baseline had 136/180 scorable runs on 52/60 questions, 40 abstentions and four invalid outputs. On its scorable questions it mentioned Pastis on 1/7 Google-positive and 1/45 Google-negative questions. Replaying the baseline and original-position diagnostic through the production simulator cache reproduced the 136 rendered answers and 40 abstentions on each input set. The four invalid outputs had no successful cache entry.

For the primary candidate, the native simulator cache returned three observed answers for the one byte-identical question, the affordable-empanada query. Google and Haiku both omitted Pastis there. All 177 slots on changed questions missed the cache. Candidate recommendation accuracy on changed inputs is **unmeasured**. No new provider generation, AI Mode reference, deployment or business edit followed.

## Reproduce

Run commands from the repository root. The public score uses Python 3, checked-in venue IDs, derivative labels and both prior public audit packets. It needs no keys, network access or private bytes.

```sh
p=cache/real/pastis-exact-question
python3 -B "$p/score.py" | diff - "$p/results.json"
python3 -B "$p/score.py" --landmark
python3 -B "$p/test_score.py"
```

The acquisition and model-input replay needs project Node dependencies and the original private worktrees. Set `SURFACED_WORKTREES` to their common parent if it differs from `~/.codex/worktrees`. For a new private replay directory use `freeze` first. For an existing one use `replay`. The freezer refuses to overwrite sealed captures. All full snapshots and excerpt text stay under the ignored `cache/raw/pastis-exact-question/` directory. The public receipt contains hashes only.

```sh
p=cache/real/pastis-exact-question
node --import tsx --test "$p/passages.test.ts"
node --import tsx "$p/freeze.ts" replay
node --import tsx "$p/export.ts" verify
node --import tsx "$p/fallback.ts" verify
python3 -B "$p/verify_controls.py"
```

For a new independently captured question, research callers can use `plan(results, cards, attachedCardRanks)` before fetching any URL, then `build(question, baselineSources, results, cards, originalPublisherRanks, lookup)` with the verified captured bytes. Results and cards carry the original one-based ranks. A missing lookup returns `undefined`. The output contains position-aligned simulator snapshots, selected passages and missingness decisions. The study adapter in [archive.ts](archive.ts) demonstrates checking the verbatim question, geography, ranks, URL and capture hashes. [Passage selector](passages.ts) · [Snapshot builder](treatment.ts)

The spending gate was committed at `16ce031`, the measured selection rule at `1a247bb`, and the scorer at `8ecbf15` before the first label join. The six private evidence artifacts were sealed beforehand. Subsequent synthetic regressions identified hidden script text, negative menu wording and same-street/wrong-city attribution. Official-card passages now also require a matching brand host and a visibly local address. The hardened implementation regenerated all six original artifacts byte-for-byte and reproduced the pre-score results. The original receipt remains the replay comparison. [Pre-score evidence seal](evidence-seal.json)

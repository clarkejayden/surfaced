# Quad unchanged-site simulator comparison

This run covers the 50 Columbia prompts from [the existing full audit](https://github.com/clarkejayden/surfaced/pull/47), with three seeded orders for each prompt and engine. The simulator always received the original Quad homepage and the captured subset of sources cited by real answers. Prompt and engine identify each matched cell. Run indices join the three slots within each cell for coverage and descriptive comparison. They do not establish a shared random draw between audit repeats and simulator orders.

## Results

| Lane | Real Quad mentions / scorable | Simulated Quad mentions / scorable | Simulated abstentions | Simulated errors | Explicit owner-cited Quad recommendations |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode / Haiku | 0 / 150 | 20 / 147 | 0 | 3 | 66 |
| ChatGPT / Terra | 0 / 150 | 17 / 147 | 3 | 0 | 75 |
| Total | 0 / 300 | 37 / 294 | 3 | 3 | 141 |

Every slot was attempted. Both sides scored at least one repeat for 99 of 100 prompt–engine cells, and both sides scored 294 of 300 individual slots. All three Terra abstentions came from `columbia.app_deadlines.this_week.short`. Haiku's three errors came from invalid passage or business selections. One Terra HTTP 520 recovered on retry. The simulator cited the Quad homepage in 205 of 294 scorable answers and explicitly recommended Quad in 141. The shared mention matcher passed 37 of those recommendations and missed 104.

| Intent or split | Haiku mentions / scorable | Terra mentions / scorable |
| --- | ---: | ---: |
| Club events | 0 / 30 | 7 / 30 |
| Join clubs | 3 / 29 | 0 / 30 |
| Application deadlines | 1 / 30 | 0 / 27 |
| Events app | 10 / 29 | 9 / 30 |
| Things to do | 6 / 29 | 1 / 30 |
| Tuning | 11 / 90 | 12 / 87 |
| Holdout | 9 / 57 | 5 / 60 |

Across the 294 scorable slots on both sides, the stable prose panel counted LionHub in 108 real and 103 simulated answers, Wat2Do in 40 and 41, Columbia Business School in 69 and 48, University Life in 46 and 28, and LionLink in 28 and 0. Columbia Undergraduate Consulting Club moved from 28 real to 58 simulated mentions. These are entity-name counts on the frozen evidence and should be read with the source and output constraints below.

Provider attempts include preflight and retry. Haiku reported 1,244,429 input and 107,255 output tokens across 151 attempts. Terra reported 575,487 input and 39,299 output tokens across 150 successful responses, including 22,761 reasoning tokens. Usage was unavailable for the single Terra HTTP 520. See [the per-run join](matched-runs.json), [the full breakdown](summary.json), and [the run manifest](manifest.json).

## Evidence and model lanes

| Lane | Real audit | Frozen simulator | Public source summaries available |
| --- | --- | --- | --- |
| Google AI Mode | String Google AI Mode, underlying model unrecorded | Anthropic Claude Haiku 5.5 (`claude-haiku-5-5`) | 263 of 452 citation occurrences |
| ChatGPT | OpenAI Responses with required web search, `gpt-6.1-terra` | OpenAI Responses, `gpt-6.1-terra`, with frozen sources and no tools | 315 of 552 citation occurrences |

The committed raw cache keys match all 300 tuples by engine, query, run, and fetch time. The 150 ChatGPT keys record `gpt-6.1-terra` and `stringChatGpt: false`. The audit adapter required a completed search. The Google keys do not identify a Google model. Provider replies confirmed both simulator model IDs.

The archived `https://joinquad.ai` capture matches the frozen owner body byte for byte on each engine and appears in all 100 contexts. Its page title and Organization and WebSite metadata identify Quad, and it contains Columbia listings alongside other campuses. The homepage supplies much richer evidence for event discovery than for club applications or deadlines. Each context also includes at least one matching external citation destination for its own prompt and engine. Each source placement came either from that prompt's cited destinations pooled over its three audit repeats or from the fixed official Quad homepage. [Source handoff PR #52](https://github.com/clarkejayden/surfaced/pull/52), [handoff documentation](../README.md), [provenance ledger](../provenance.json)

I reviewed the 42 external entries against their public destination identities and metadata. They are short summaries from the archived String fetch workflow, with a mix of university pages, services, app stores, and other publishers. The summary catalog contains no full third-party response bodies, so the original wording and every summarized fact cannot be independently authenticated offline. The review found no apparent fabricated source identity or verbatim summary overlap with any archived answer, including a normalized contiguous 20-word check. Source choices still carry information from the audit. The generation request contains the query, shuffled source bodies, and source URLs. It excludes the original audit answer, citation snippets, cards, and scored labels.

## Interpretation

This measures **citation-conditioned generation**. The homepage is supplied even though the real audit never cited it. External sources were selected after observing which pages the real answers cited. Summarization, omitted citations, and post-audit capture times change the evidence given to the proxies. Narrow extracts are particularly limiting for a time-sensitive query. The generative task is an extractive shortlist of up to five recommendations. The real audit permitted broader prose and, for Google, could return place cards. Competitor table counts use fixed stable-entity aliases and the same prose-only matcher for both sides on scorable slots.

The target headline uses Surfaced's existing contextual Quad matcher on rendered simulator text and the audit's exported labels. A simulator row can explicitly recommend a label such as “Quad” with a verified official citation and still fail the shared context rule. The supplemental owner-cited recommendation count surfaces that distinction. It is computed from the simulator's rendered recommendation label plus its cited owner snapshot. Mentioning a business inside an excerpt can also count in the text matcher.

The real cohort contains zero positive target examples. Sensitivity is undefined, and the comparison only describes this audited panel under the supplied evidence. It cannot establish an organic visibility rate, retrieval probability, or positive effect from an edit.

## Reproduce the checks

Use Node 24 and the project dependencies. From the repository root:

```sh
folder=cache/exports/quad/2a/baseline-run
node cache/exports/quad/2a/build-frozen.mjs --check
node --import tsx "$folder/compare.ts" verify
```

The first command verifies the handoff inputs offline. The second validates the 300 unique joins against the public audit and recomputes the metrics from sanitized records. The packet contains canonical ID labels, status, source IDs, timestamps, and target evidence flags. Model answer excerpts, raw cache entries, source bodies, account identifiers, and live citation URLs are absent from this comparison packet.

The live runner uses the production `createSimulator`, model factories, Quad prompt grid and audit business registry. It caps parallel calls at three per lane, reuses exact cache hits, retries transient failures at most twice, and checkpoints batches. Usage is provider-reported and counts output reasoning tokens when reported. Invoice totals were unavailable. The Haiku provider returned HTTP 200 for its preflight but the adapter rejected an unknown passage or business. The sample was kept as a preflight failure and the same key was filled successfully by the first official batch. No transport fallback was used.

The three production order indices use seed 19. A seeded shuffle can repeat an arrangement, particularly with short lists. Three distinct sequences occurred for 43 of 50 Haiku contexts and 38 of 50 Terra contexts. Cache keys still include the order index and its seed. A cache-only check replayed the first prompt for both engines through the unchanged production simulator on the main-based worktree, with model and source snapshots identical to generation. Those six records and all 297 cacheable rows in the full run were checked against the live checkpoint, including answer text and timestamps in the private cache. Validation failures remain errors and appear as cache misses on replay. The shipped files support scoring replay without that cache.

To reproduce generation, stage the handoff sets plus their builder, catalog and ledger in a private working directory as `input/`. Create its `generated/` subdirectory, then provide the normal project model credentials through your environment. Use a fresh working directory for logs unless intentionally reusing the same run's `generated/` cache. The runner appends checkpoints. For each lane run:

```sh
node --import tsx "$folder/generate.ts" google_ai_mode "$work/input" "$work" live
node --import tsx "$folder/generate.ts" chatgpt "$work/input" "$work" live
```

The `sample` and `offline` modes prevent network access and replay three slots or all 150 in a lane. `compare.ts collect "$work" "$frozen_commit" "$handoff_head"` verifies those replay logs and regenerates the shareable JSON. It needs the privately held live logs and both Git refs. Exact file, generator, audit and base-code identities are in [manifest.json](manifest.json).

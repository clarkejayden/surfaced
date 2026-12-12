# Workstream 2a — simulator engine design

**Owner: Kuljot.** Given the same customer question and a frozen set of pages, which businesses does a model recommend? First run the original pages and compare the answers with Kian’s real audit. Then give Jayden the same engine to test edits. The simulator estimates visibility **conditional on reading those pages**. Organic discovery after publication is measured by a later real audit.

## 1. What Jayden can rely on

| Jayden’s ID | What 2a guarantees |
| --- | --- |
| A1 (one answer per prompt and order) | `simulate(prompts, set, { engine, orders, seed })` emits one `AnswerRecord` per prompt per order. `prompt` is the prompt ID and `run` is the zero-based order index. |
| A2 (same shuffle before and after) | The seed, prompt ID and run index determine the same permutation of source positions for every candidate. |
| A3 (edited page stays in place) | `withEditedSnapshot()` replaces `id` with `id~edit` in place for every affected prompt. The original set stays available. |
| A4 (frozen sources only) | Generation reads only the prompt’s frozen pages. Search and capture happen during preparation. Fenced JSON-LD from 2b reaches the model intact. |
| A5 (missing or empty context) | A missing or empty prompt context yields a `no_answer` row for each requested order. |
| A6 (shared business IDs and answer format) | `findMentions()` maps answer text to canonical IDs in first-mention order using the shared registry. Rows include `source: "simulated"`, `snapshot_set_id`, raw text and cited URLs. |
| A7 (failed calls and scoring) | A failed call or invalid citation yields `error` with a reason. The scorer excludes it and reports coverage. |
| A8 (model choice for each engine) | Fast mode targets `google_ai_mode`, which defaults to Claude Haiku 5.5. The `chatgpt` target defaults to `gpt-6.1-terra`. The target engine stays in Jayden’s existing request. See the [provider plan](2a-provider-plan.md). |
| A9 (parallel calls and rate limits) | Jayden can submit the baseline and candidates concurrently. Within one process the simulator runs at most three generator calls at once and shares identical in-flight requests. |
| A10 (repeatable runs and exact replay) | Pin the generator version and its supported sampling settings for each comparison. The seed fixes source order. An exact replay uses saved generations because live model outputs can still vary. |
| A11 (source type and business ownership) | Classify owner sources as `own_site`, `google_business_profile` or `yelp` with a canonical `business_id`. Mark a reviewed best-of list `listicle` so 2b can run its what-if. |
| A12 (baseline agreement with the real audit) | Kuljot owns the unchanged simulated-versus-real comparison, including competitors and an independent real-repeat reference where available. Jayden owns candidate lift. |

[Shared answer and simulator types](../src/shared/types.ts) · [Jayden’s 2b decisions](https://github.com/clarkejayden/surfaced/blob/cf9a8d4e9f983a3fbf245a4c583c35b68af0b38f/docs/2b-design.md)

## 2. What goes into a frozen set

1. Kian supplies the exact prompt list, localized real audit and canonical registry for the partner and competitors. Record the actual search surface and location. A Google AI Overview capture and an AI Mode capture are distinct observations. The [audit handoff](2a-simulator.md#kians-audit-handoff) gives the file manifest and command.
2. Freeze one set per engine using that engine’s audited prompt IDs. For each prompt, reserve room for the owner’s site and listings, add citations from that engine’s successful answers, then fill the remaining places from a located String search. Cap the context at eight pages. Use the same area as the audit, such as the Meatpacking District for the venue grid.
3. Read public websites with String fetch and use String’s hosted browser for public Yelp and Google Business Profile listings. Record the URL, source kind, owner ID where applicable, capture time and page text. Surface failed captures for review. Save the set so every candidate reuses the original evidence.
4. Mark best-of lists explicitly. Including the owner’s page or replaying an audit citation gives the simulator access to that source by design. An edit can change what the model recommends once it reads the source. Modeling whether an edit changes retrieval is a separate experiment.

## 3. How an answer is generated

Fresh simulations default to `claude-haiku-5-5` for `google_ai_mode` and `gpt-6.1-terra` for `chatgpt`. Terra uses the Responses API with JSON mode and no tools. Its cache identity includes the model, endpoint, instructions and settings. A compatible legacy override such as `SIMULATOR_GPT_MODEL=gpt-4.1-mini` retains its Chat Completions settings and cache identity. `SIMULATOR_GOOGLE_PROVIDER=gemini` explicitly selects the previous Google-target generator and its cache. The input contains the customer’s query, the shuffled pages and their URLs. Keep the real answer, business registry and target identity out of the generator. Each recommendation must name a business found in the cited page and supply a verifiable excerpt. The shared name matcher scans the rendered answer, including excerpts. An excerpt can therefore contribute a mention for a business the generator did not select. A competitor outside the registry can still surface in the answer for review.

Use three orders in fast mode and ten for a fuller run. Retain every answer and status. **Jayden’s headline pools binary mentions across scored answers.** Taking the median of three yes/no results would discard the difference between one mention and zero. Cached generations preserve exactly what was shown in the demo.

## 4. Calibration against the unchanged audit

| Decision | How to score it |
| --- | --- |
| Comparison | For each engine separately, compare Kian’s real answers with simulations on the original pages, using the same prompt IDs, search geography and registry. Tune on the tuning prompts. Freeze the settings before reporting held-out agreement. |
| Denominator | A prompt and engine contribute if both sides have at least one `ok` answer. Pool all scored repeats on each side. A valid answer that omits the business counts in the denominator. Show errors, absent answers and unmatched prompts alongside the rates. |
| Numerator | Count each canonical business once per scored answer containing its name or alias. Apply the same text evidence rule on both sides. Keep card-only, address-only and link-only appearances in the audit’s separate evidence metrics. |
| What to report | Show counts, denominators and the signed gap in percentage points for the target and competitors named on either side. Report Pearson correlation across business rates alongside those gaps. An independent real repeat provides a reference for natural variation. |
| Reading the result | With no matched scored prompts, mark the comparison unmeasured. Constant rates make correlation undefined, and with only two businesses correlation can be perfect despite large gaps. Show the individual rates and coverage in either case. |

**Worked example, synthetic.** A partner is named in 2 of 3 scored real answers and 1 of 2 scored simulated answers. The rates are 66.7% and 50.0%. The simulator undershoots the partner by **16.7 percentage points**. A failed fourth real request is shown in coverage. This baseline gap measures agreement. Jayden’s later before/after comparison measures predicted lift.

In the 2a checkout, `node --import tsx src/simulator/cli.ts calibrate calibration-plan.json` runs the unchanged baseline using the saved audit and frozen pages. The report includes both denominators, the gap per business and each engine’s coverage.

## 5. Who does what after calibration?

| Owner | Delivers |
| --- | --- |
| Kian · real audit | Engine-specific real captures, including a fresh repeat where available. Later rechecks measure actual visibility. |
| Kuljot · 2a | Frozen originals, editable copies, generated answer rows, engine-specific agreement and coverage. Investigates mismatches in retrieval inputs, generation and parsing. |
| Jayden · 2b | Drafts and fact-checks changes, calls 2a on each candidate, selects on tuning prompts, and reports held-out **predicted** mention-rate lift and factual accuracy separately. |

Jayden runs a harmless footer edit as the negative control and a hypothetical inclusion on an already-cited best-of list as the positive control. If the footer moves the headline or the positive control consistently fails, inspect the paired answers before presenting a winning edit. The pilot would receive recommendations for review.

## 6. Decisions still open in Jayden’s doc

| Decision | Current answer and owner |
| --- | --- |
| Pilot | Confirm the pilot and review handoff with the team. |
| Provider for the two LLM rewrites | Jayden chooses the provider for content improvement and authoritative tone. The 2a provider choice applies only to simulation. |
| Negative-control threshold | Jayden proposes a footer change with absolute held-out lift under 10 percentage points **and** a 95% interval containing zero. Kian and Jayden still need to confirm this interpretation. |
| Evidence for inaccurate claims | Jayden needs the exact cited paragraph and its source URL for each disputed answer. Kian and Jayden still need to agree on the handoff. A simulator excerpt is evidence about a prediction only. |

Jayden also flags three accuracy rules for 2b review. Its current policy accepts a reservations “yes” without a channel, requires both times for a claim about Monday opening hours, and accepts overlapping price ranges. These settings do not feed the 2a mention rate.

## 7. What remains to demonstrate

The offline fixture exercises the simulator and a paired edit. Broad held-out calibration is pending. For a partner result, capture an unchanged real audit, run the configured generator on the matching frozen pages and publish counts, gaps, coverage and the real-repeat comparison where available. Jayden flagged the three-call concurrency limit as a risk to the two-to-three-minute target. Time a cold run with the chosen provider before choosing a higher limit. Jayden budgets 108 generator calls for ten prompts, three orders, one engine and three candidates including the held-out winner and footer control. The positive control is a separate experiment.

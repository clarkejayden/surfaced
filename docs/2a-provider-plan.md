# 2a simulator provider plan

The 2a implementation defaults to `claude-haiku-5-5` as the candidate for
`google_ai_mode` and `gpt-6.1-terra` for `chatgpt`. Use a comparable real ChatGPT
audit when calibrating the GPT simulation. Each run uses one configured generator
per target. A failed call returns an error for that answer. Select Gemini
explicitly with `SIMULATOR_GOOGLE_PROVIDER=gemini` for fresh Gemini generations
or replay of existing Gemini results. See the [simulator runbook](2a-simulator.md).

**Status.** A live Haiku run on five frozen Brooklyn pages returned a scored answer citing three sources. Replaying it with credentials removed and network disabled reproduced the same report. Both Google and the simulation mentioned Beat the Bomb for that one prompt. The [Pastis evaluation and 2b handoff](../cache/real/pastis-organic/README.md) covers 15 fresh questions and 45 scored answers on each side. The revised retrieval produced 11 Pastis mentions against 7 from Google. This measures baseline agreement with an unchanged website.

## ChatGPT Search model status on December 12, 2026

| Surface | Configuration in Git | What it measures |
| --- | --- | --- |
| OpenAI web-search audit ([companion PR for Kian](https://github.com/clarkejayden/surfaced/pull/10)) | `OPENAI_MODEL` defaults to `gpt-6.1-terra`. Responses requires a completed live web search with the approximate NYC location. | A successful run supplies the OpenAI API reference and answer citations. |
| Frozen-page simulation | `SIMULATOR_GPT_MODEL` overrides `OPENAI_MODEL`, then the `gpt-6.1-terra` default. Terra uses tool-free JSON mode on Responses. | Predicts mentions from a dated set of supplied pages. The Pastis tests published so far measured the Google AI Mode target with Haiku. |

The December 12 pre-migration audit on [Kian’s PR #4](https://github.com/clarkejayden/surfaced/blob/e22464224e48f22bc39252665e9baa4182b3b407/src/engines/chatgpt.ts) defaulted to `gpt-5-mini`, which OpenAI shut down on December 11, 2026. The simulator previously defaulted to `gpt-4.1-mini`. OpenAI lists Terra as the replacement for GPT-5 mini and January 14, 2027 as the shutdown date for GPT-4.1 mini. The simulator and companion audit changes both select Terra by default. Clear any existing model override pinned to a retired version when applying the changes. Request contracts and offline replay were checked locally. Live API behavior and ChatGPT agreement remain unmeasured. [OpenAI API deprecations](https://developers.openai.com/api/docs/deprecations) · [GPT-6.1 Terra model capabilities](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

For the first comparison, run the same unbranded prompts in the same locale. Save the `web_search_call` status, cited URLs and `web_search_call.action.sources` from each live reference. Count how often independent frozen sources contain venues the reference recommended, then measure whether the simulator picks them. Use held-out prompts and report mention counts, abstentions and missed positive queries. To claim agreement with the consumer ChatGPT Search product, collect a separate sample from that product with a consistent location and memory setting. [OpenAI web-search guide](https://developers.openai.com/api/docs/guides/tools-web-search) · [ChatGPT Search](https://help.openai.com/en/articles/9237897-chatgpt-search)

For a website comparison, record the exact label shown in the ChatGPT model picker, such as **ChatGPT 6.2 with Search**. Keep that selection fixed across the batch and report agreement with it separately from the Terra API reference.

## Fresh answers and offline replay

- **Kian owns the real audit.** Use String to measure real Google AI Mode answers
  with location. Export the actual answers and cited URLs with the prompt IDs and
  location. Kuljot freezes the cited pages with String for simulation. A GPT
  simulation requires a comparable ChatGPT audit of the same prompts and location.
- **Kuljot owns simulation and calibration.** Generate from the prompt and its
  frozen source text and URLs only, with web search, tools and live retrieval
  disabled. Use a neutral answer instruction and cite only supplied URLs.
  Cache hits replay saved generations. An exact miss in fresh mode calls the
  configured model with server-side credentials and saves a successful result.
  Without credentials or on provider failure, surface a clear error. Under
  `CACHE_ONLY=1`, an exact miss surfaces a replay error and makes zero network
  calls. Demo edits must already be cached. Cache-only cannot generate an answer
  to an arbitrary new edit, and an uncalibrated local model could generate text
  but provides no measured basis for treating its answers as a proxy for either
  real engine.
- The Haiku cache key includes the target engine, a versioned provider and model
  identity, the API version, generation settings and rendered instructions,
  plus the prompt, seed/order and ordered source URLs and text. Gemini and GPT
  keep their earlier cache identities. Keep the configuration and source
  provenance in the calibration run manifest alongside the saved answer records.

## Keep pairs comparable and preflight spend

1. In fast mode, run one target (`google_ai_mode`), the 10 fast prompts and
   three seeded source orders per prompt. Start with one unchanged prompt and
   inspect its citations before running the grid. Freeze a deterministic context per
   prompt from the cited pages, the business's site and listings, and any
   located-search fill. Select pages and fix per-page text budgets from the
   baseline. Reuse the same source positions, order seeds, budgets and generator
   settings for every edit. Only the changed page's contents vary in model
   input. Preserve relevant excerpts and supplied JSON-LD. If an edit is clipped
   away or its page is absent, flag that case before spending on it.
2. Count tokens on the actual rendered requests before a batch. Set explicit
   input and output caps and tally cache misses across baseline, edits and
   controls. Check the projected usage against the team's available budget and
   rate limits before dispatching. Reuse baseline generations, deduplicate
   identical in-flight requests and cap concurrency. Measure actual usage and
   cold-run time on a small sample before scaling up. While waiting for Kian's
   export, exercise these checks on local fixtures and stage the replay inputs.

## Acceptance and handoff

- **Baseline agreement.** Ask Kian for real rows with prompt IDs and split,
  engine, location, run, answer text, status, cited URLs, and the business roster
  with aliases. Use tuning prompts for simulator choices and lock those choices
  before held-out scoring. On unchanged snapshots, compare held-out simulated
  and real mention rates within prompt/engine pairs that have scorable answers
  on both sides. Real citations can guide snapshot collection. Keep the real
  answers, place-card lists, mention labels and roster out of the generator and
  use the roster only for scoring with the same canonical matcher on both sides.
- Include the target and competitors named on either side. Pool scored rows
  within the matched prompts on each side. Report per-business counts and
  denominators, percentage-point differences and Pearson correlation across business mention rates
  per engine, as in the 2a calibration runner. Show the individual gaps alongside it.
  Flag undefined correlation when the rates have no variation.
  Report matched prompt coverage and both sides'
  scored, error, no-answer and unmatched counts, including exclusions for
  missing frozen context. Where independent real reruns exist, compute the same
  agreement on matched real repeats as a reference for natural variation. If repeats are unavailable, say so. Sparse coverage or poor
  agreement limits the result to an exploratory demo. If Haiku fits poorly,
  inspect missing sources and name matches first. If needed, try GPT on tuning
  prompts and validate the selected configuration on fresh held-out prompts.
  All lift is predicted
  within the frozen sources. Live discovery, indexing and ranking remain
  outside that measurement.
- **Controls and replay.** Run an irrelevant footer edit as a negative control
  and a labelled what-if inclusion on a cited best-of list as a positive control
  on prompts that read it. Check that the footer does not produce material lift
  relative to run noise and look for directional lift from the hypothetical
  listing. Inspect paired answers and qualify results if either control behaves
  unexpectedly. Replay the curated baseline, edits and controls with credentials
  absent and network disabled. Compare outputs and scores to the saved run and
  verify an intentionally uncached edit reports a miss.

[Jayden's 2b design](https://github.com/clarkejayden/surfaced/blob/cf9a8d4e9f983a3fbf245a4c583c35b68af0b38f/docs/2b-design.md#1-what-2a-must-match-compatibility-checklist) A8 is superseded **only for provider choice**. The remaining A8
constraints and the rest of the checklist still apply, including A12
(Kuljot owns calibration). Jayden owns rewrites, fact-checking and held-out
lift. `simulate(prompts, set, { engine, orders, seed })` still returns one
`AnswerRecord` per prompt ID and zero-based order index, with canonical mentions,
`source: "simulated"` and snapshot set ID. Empty context yields `no_answer`.
Failed generation yields `error`. Pair with `withEditedSnapshot()` and reuse
the order seeds. The headline is pooled binary mention rate with raw counts
over scored answers, excluding errors and no-answers with coverage reported.
Lift is after minus before in percentage points.

**Handoff to Jayden.** Use `simulate()` and `withEditedSnapshot()` for paired lift. Haiku is the default behind `google_ai_mode`, and GPT serves the `chatgpt` target.

See the [team planning doc](planning.md) and [2b setup context](CONTEXT.md).

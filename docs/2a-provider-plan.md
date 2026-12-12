# 2a simulator provider plan

The team has Claude and OpenAI API access and can use its existing server-side
credentials. Start with one pinned, low-cost Claude Haiku model as a **candidate
simulator for `google_ai_mode`**. Use one pinned GPT model for `chatgpt` when Kian
has a comparable real ChatGPT audit. No Gemini signup is required. Each run uses
one configured generator per target. A failed call never triggers a silent model
switch or a second provider call for the same answer.

**Status.** The upstream main branch still has a simulator stub. Kuljot's local
2a implementation elsewhere still routes Google to Gemini. The Claude simulation
adapter has yet to ship, and held-out agreement against Kian's real audit is
pending. The steps below are implementation and acceptance checks.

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
- Key the cache by target engine, provider, exact model ID and a digest of the
  actual ordered input (rendered instructions, prompt, source URLs and retained
  page text), plus generation config such as seed/order, output cap, sampling,
  and template and context-policy versions. Record those identifiers, digest and
  config with the result, along with the prompt ID, run and snapshot set ID.
  An edit that reaches the model, a provider change or a config change must
  produce a different key. Keep provenance in cache metadata or a run manifest
  so the shared answer record stays compatible.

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

**Handoff to Jayden.** Keep `simulate()` and `withEditedSnapshot()` as-is for paired lift. Plan on Haiku as the candidate behind `google_ai_mode` and GPT behind `chatgpt` when a comparable audit is ready.

See the [team planning doc](planning.md) and [2b setup context](CONTEXT.md).

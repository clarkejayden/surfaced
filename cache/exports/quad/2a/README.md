# Quad frozen sources for 2b

Use [frozen-google_ai_mode.json](frozen-google_ai_mode.json) for Google AI Mode or [frozen-chatgpt.json](frozen-chatgpt.json) for ChatGPT, one set per engine. Both are native `SnapshotSet` files. Use the original [50 prompts](../prompts.json) and [canonical business registry](../businesses.json). The target ID is `quad`. Its editable snapshot is `quad-home` at `https://joinquad.ai`, with the exact Markdown from the [committed official homepage capture](../../../snapshots/b91baa69e16f2207bde56af595e59253.json), saved at 2026-12-12 23:24:18 UTC. The registry retains the audit's ambiguity rules for the name “Quad”.

## Run a before/after pair

From the repository root. Use Node 24 and install the project dependencies once with `npm ci`.

```sh
dir=cache/exports/quad/2a
node "$dir/build-frozen.mjs" --check
node --import tsx "$dir/handoff.ts" smoke

# With ANTHROPIC_API_KEY set in the environment for fresh Google AI Mode simulation:
unset CACHE_ONLY
plan=$(node --import tsx "$dir/handoff.ts" plan google_ai_mode)
# Edit "$(dirname "$plan")/edit.md" to try your own full replacement Markdown.
node --import tsx src/simulator/cli.ts run "$plan"
```

The plan starts with the frozen full homepage and appends a small sample edit. It runs `columbia.events_app.none.short` with one source order and seed 19, for two model requests. Pass another exact prompt ID after the engine if needed. For ChatGPT, generate the plan with `plan chatgpt` and set `OPENAI_API_KEY`. Google AI Mode defaults to Claude Haiku 5.5. Use `SIMULATOR_GOOGLE_PROVIDER=anthropic` to select it explicitly, and `ANTHROPIC_WORKSPACE_ID` if your key requires it. Both plans load the frozen evidence from Git and use no String calls. A model request uses the configured provider, or reuses a matching simulator response cache entry. `CACHE_ONLY=1` needs an existing cache for the exact engine, model, prompts and source content. This handoff includes no model response cache. The `smoke` command uses mocked generation and needs no model credential.

For the 2b tournament, follow the [Pastis handoff](../../../real/pastis-meatpacking/README.md) and the runnable example in [handoff.ts](handoff.ts). Load the chosen set, bind `createSimulator({ businesses })`, build candidate sets with `withEditedSnapshot(baseline, baseline.snapshots["quad-home"], candidateMarkdown, distinctSetId)`, and build the negative control with `footerControl(baseline, "quad-home").set`. Pass those to `runFixTournament` with only the engine for that set. The existing prompts contain 30 tuning and 20 holdout IDs. Keep the same seed and source orders across arms. Inspect both arms for errors or abstentions and compare matched prompt/engine/run rows before interpreting lift. This folder supplies CLI/API inputs for Jayden's workflow.

## Coverage and provenance

| Audit engine | Audit rows | Prompt contexts | External snapshots | Distinct cited placements in prompt contexts | Audit citations represented by captured text |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode | 150 | 50 | 30 | 170 | 263 of 452 |
| ChatGPT | 150 | 50 | 28 | 170 | 315 of 552 |

The Columbia audit export records three runs per prompt and engine on December 12, 2026 UTC. Each context pools the captured destinations cited by that engine across the three runs, deduplicates them, and includes the Quad homepage. All 100 contexts have 1–7 captured external sources plus the owner page. Across both sets there are 42 distinct external captures, 16 shared. Every external placement comes from that prompt's own audit citations for the selected engine.

- [captures.json](captures.json) records each checked destination, source classification, capture time and HTTP status. The 42 String reads yielded public-page summaries, each at most 330 characters, with publisher or service attribution. Dynamic pages can have changed since the audit. The full third-party responses are outside this handoff.
- [provenance.json](provenance.json) maps original citation positions in [raw.json](../raw.json) to snapshots or gap statuses and records per-engine coverage. The two String citation wrappers returned public Columbia destinations. The ledger references their audit positions and keeps only the destinations. Tracking and session parameters were stripped. Content selectors such as app IDs and group filters were preserved.
- `audit_metadata_only` means no matching page capture was selected. Those 164 Google AI Mode and 226 ChatGPT citation occurrences stay in the ledger. The 25 login-only and 11 Maps directions occurrences also stay out of model context. Audit answers, answer-derived citation snippets, place cards and mention labels were excluded from the model input. The canonical registry is used to score generated text.
- `node cache/exports/quad/2a/build-frozen.mjs` rebuilds both sets and the ledger from the committed audit exports, the original homepage and the bounded capture catalog. `--check` verifies exact regeneration with zero network calls.

This is **citation-conditioned replay**. Visible citations are a partial trace of answers that already happened. The simulator is explicitly given Quad's homepage alongside that evidence, then extracts its own recommendations from the frozen text. A pair shows what the simulator does **if it reads this version of the homepage**. Natural extraction would require sourcing independently of audited answer citations and letting retrieval determine whether the homepage appears. The replay cannot estimate that inclusion probability or the effect of a live change on engine visibility.

A live Google AI Mode simulator pair through the standard CLI returned two successful Claude Haiku 5.5 responses for the default prompt. The mocked 2b tournament checked both engines, including the holdout pair and footer control. These are workflow checks. A lift estimate needs a proper paired measurement.

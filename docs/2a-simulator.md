# Frozen-source simulator

Workstream 2a runs each prompt against its frozen context and produces the shared
`AnswerRecord[]`. The simulation estimates what an answer might say **if the model
reads the frozen pages**. Use real audits to measure visibility after deployment.

## Offline walkthrough

```sh
mkdir -p cache/raw
node --import tsx src/simulator/cli.ts demo > cache/raw/simulator-demo.json
CACHE_ONLY=1 node --import tsx src/simulator/cli.ts demo
```

The credential-free synthetic demo uses two ceramics prompts, two target engine
labels, three paired orders, and one owner-page edit. It
emits 12 records on each side and the shared visibility report, with the target
named in 0 of 12 fixture answers before and 6 of 12 after. The fixture businesses,
URLs, and improvement are synthetic.

## Use it from 2b

```ts
import { createSimulator } from "./src/simulator/simulate.js";

const simulate = createSimulator({ businesses });
// Pass simulate directly to runFixTournament or call it as a SimulateFn.
const records = await simulate(prompts, frozen, {
  engine: "google_ai_mode", orders: 3, seed: 19,
});
```

Use the same canonical `Business[]` (id, name, aliases, domains) for the real audit,
scoring, and simulation. Include the partner and relevant competitors. To use the
exported `simulate` directly, set `SIMULATOR_BUSINESSES_FILE` to a JSON file containing
that array. A missing or invalid registry raises a configuration error. The scoring registry is applied after generation. The model sees only the customer query, page URLs and frozen page content, so it can surface an untracked competitor.

Engine labels identify the audit surface being simulated. Configure fresh
generations on the server with the following settings.

| Engine | Generator and credentials |
| --- | --- |
| `google_ai_mode` | `claude-haiku-5-5` by default (`SIMULATOR_GOOGLE_PROVIDER=anthropic`). Set `ANTHROPIC_API_KEY` and optionally `ANTHROPIC_WORKSPACE_ID` to select a workspace. |
| `google_ai_mode` with `SIMULATOR_GOOGLE_PROVIDER=gemini` | `gemini-2.5-flash-lite` with `GEMINI_API_KEY`. Use `SIMULATOR_GEMINI_MODEL` to select a compatible model. |
| `chatgpt` | `gpt-6.1-terra` with `OPENAI_API_KEY`. Set `SIMULATOR_GPT_MODEL` for simulator-only experiments or `OPENAI_MODEL` for a shared override. Blank values fall through to the default. |

Haiku selects a business name and an ID from the numbered passages on the frozen pages. The adapter copies a literal excerpt from that passage, and the shared renderer verifies the name, source and quote. Fenced structured data stays together as one passage. The generator has no network tools.

Haiku uses Anthropic Messages API version `2026-10-21`, a JSON schema, a
4,096-token output limit and a three-minute request timeout. Haiku requests
omit sampling parameters and retrieval tools. Terra uses the Responses API
with JSON mode, a 25,000-token output allowance covering reasoning and the answer,
and a two-minute timeout. It sends the query and frozen pages without tools or
sampling parameters. Provider failures, incomplete answers and refusals surface
as generation errors.

Legacy GPT overrides keep Chat Completions with temperature 0 and JSON mode.
To replay a saved GPT generation without credentials, set `CACHE_ONLY=1` and
`SIMULATOR_GPT_MODEL` to its original model (for example, `gpt-4.1-mini`). Use
the same frozen input, prompt, seed, orders and cache directory. Terra uses its
own cache identity. See the [2a provider plan](2a-provider-plan.md).

For a different backend, pass a `generators` mapping to `createSimulator`. Each
generator supplies a versioned `id` and returns an object with a `recommendations`
array. Each recommendation gives the page's spelling of the business `name`, a 1-based `source` index into the
shuffled pages, and an `excerpt` copied from that page.

The generator chooses and orders recommendations. The simulator renders text
from the names the model selected and verified excerpts, then uses `findMentions()`
and resolves citation indices to the frozen URLs. An excerpt must match the
page after folding whitespace. The business name must also appear on the cited page. The bounded, extractive format lets
us verify provenance. It can miss paraphrased or implicit recommendations.

The prompt ID, seed, and order index determine the source permutation. An edit
made with `withEditedSnapshot()` preserves page positions. The conditional
mode passes the complete edited Markdown to the generator, including fenced
JSON-LD. Organic edits use the page budget below. An empty context or
a valid empty generation yields `no_answer`. A dangling reference, failed provider
call, invalid recommendation, or cache-only miss yields `error`. Shared scoring
counts those rows as coverage and excludes them from the mention denominator.

Up to three requests share one process-wide queue across calls and simulator
instances. Successful generations and valid empty responses are retained in
`cache/raw/simulated` (override with `SIMULATOR_CACHE_DIR`). Identical in-flight
requests share a result. The cache key includes the engine, generator identity,
prompt, run seed, and ordered page content and URLs. Haiku uses a new identity
that incorporates its model, API version, instructions and generation settings.
To replay existing Gemini entries, use `SIMULATOR_GOOGLE_PROVIDER=gemini` and
the same Gemini model as the saved run. GPT replay uses the same GPT model as
the saved run. Credentials and workspace selection are excluded from the cache.
The latest 8,192 entries are retained. `CACHE_ONLY=1` replays saved generations
without provider credentials and surfaces misses without opening a model connection. Live model
results can vary even with low-variance settings. Reuse the cache to reproduce
the same generated records.

## Predict ordinary visibility

From a checkout with dependencies installed, run the approved questions through located ordinary search and both frozen-source readers:

```sh
SURFACED_STRING_MCP=1 npm run --silent simulator -- predict docs/quad-organic/ordinary.json
```

The plan specifies the prompt and registry files, geography, batch name, engines, order count and seed. Copy it for another business. Put output under `cache/raw/` for private storage. Each question and repeat has a durable observation ID. The two readers share that observation. Search receives the exact question and geography. Target URLs in `pages` annotate retrieved pages for edits. Readers see the ranked source text and URLs. A third-party citation can support a recommendation. Target and competitor identities are matched on selected labels with cited evidence for ambiguous names.

Use a new batch name to collect another observation window. The upstream provider may cache replies. Set `CACHE_ONLY=1` for offline replay. For a staged freeze, use the Quad manifests in the [comparison runbook](quad-organic/README.md). `predict` accepts that frozen set via `baseline`. Its output includes retrieval status per reader slot, answer status and scorable denominators. Unresolved ranked destinations yield partial coverage when usable sources remain. Missing and wholly unusable observations yield errors.

For paired edits pass a frozen baseline and `edit: { "page_urls": ["https://example.com/"], "markdown_file": "after.md", "set_id": "after" }` to `run`. Include any verified equivalent URLs in both the page annotations and edit list. Only matching fetched bodies change. All other slots reuse the original answers, including failures. The paired lift denominator contains slots scorable on both sides. With no matching page the pair has identical outcomes, and reports zero lift when a pair is scorable.

Jayden’s homepage-included test uses `prepare-forced` (legacy alias `prepare`) and `run`, or the dashboard’s homepage edit test. The [Quad 2b handoff](../cache/exports/quad/2a/README.md) supplies the existing frozen sets and tournament smoke.

## Import a legacy single-capture organic baseline

Export the shared `Prompt[]` and capture ordinary localized Google results
through String (`engine: "google"`) for the exact same queries. For a fast run,
use the prompts marked `fast_mode: true` and collect only those queries. Keep
the search capture with its timestamps and locale so the frozen baseline can
be reproduced. Collect fresh searches for a fresh evaluation.

To collect ordinary results for your own prompts, save this as `capture.json` beside the prompt file. Use the same location and coordinates as the real audit.

```json
{"prompts":"prompts.json","where":{"location":"Brooklyn, New York"},"cache":{"batch":"brooklyn-initial"}}
```

```sh
SURFACED_STRING_MCP=1 node --import tsx src/simulator/cli.ts capture-organic capture.json > searches.json
```

The collector uses the signed-in String MCP connection. A server with String API credentials can omit the MCP flag. Ordinary search and page reads are cached by batch. URL wrappers are resolved before export. Unreadable pages retain their search snippets. Repeat with `CACHE_ONLY=1` to reproduce the file offline, or use a new batch label to measure a later date.

Save this manifest beside the two input files. `pages` is optional and
classifies exact destination URLs already present among the results.

```json
{
  "id": "brooklyn-organic",
  "prompts": "prompts.json",
  "searches": "searches.json",
  "pages": [
    { "url": "https://studio.example/classes", "kind": "own_site", "business_id": "studio" }
  ]
}
```

One entry in `searches.json`, keyed by the exact prompt ID, looks like this.
Provide a location, coordinates, or both. Both result arrays are required and
may be empty. `page_text` and `page_fetched_at` are optional. Use page text only
when the result's destination page was successfully read.

```json
{
  "p1": {
    "query": "pottery classes nearby",
    "location": "Brooklyn, New York, United States",
    "coordinates": { "latitude": 40.68, "longitude": -73.98 },
    "fetched_at": "2026-12-12T08:00:00Z",
    "results": [
      {
        "title": "Studio classes",
        "url": "https://studio.example/classes",
        "snippet": "Weekend pottery classes.",
        "page_text": "Our studio offers weekend pottery classes.",
        "page_fetched_at": "2026-12-12T08:05:00Z"
      }
    ],
    "places": [
      { "name": "Clay Studio", "mapsUrl": "https://www.google.com/maps?cid=123", "category": "Art school", "address": "1 Main St" }
    ]
  }
}
```

```sh
node --import tsx src/simulator/cli.ts prepare-organic prepare-organic.json \
  > frozen-organic.json 2> organic-coverage.json
```

Resolve String wrappers and short Maps links to their public destinations before
export. The offline importer keeps the first eight usable distinct organic URLs
and the first three usable local cards in their captured order. A result needs
a URL and title or snippet. A place needs a name and a destination URL. It cites
the card's Maps URL when available and falls back to the card's source URL.
Organic results and local cards are selected independently. The set keeps
prompt-specific snippets even when a URL recurs. Missing captures or query
mismatches fail preparation. Check the report for short or empty contexts,
skipped entries and malformed optional page timestamps.

Freeze the set before calibration or edits. Use the same Haiku generator,
registry, order count and seed when comparing retrieval methods. Use `calibrate`
on tuning prompts while developing the baseline. After settings are fixed,
compare held-out predictions against a separate real audit of the unchanged
website in the matching locale. Report the target mention counts and
denominators, signed gap and coverage. Search snippets and local cards record
what appeared in the captured results. Fetched page text records what the
source served and can contain material beyond the search snippet. Measure AI
visibility with the real audit.

For organic 2b edits, select a retrieved owner URL with
`retrieval.channel === "organic"`, `retrieval.page` present and the target's
`business_id`. Pass edited page Markdown to `withEditedSnapshot()` or use it
as the run plan's `markdown_file`. Start from `retrieval.page.markdown` when
building the edit. Each fetched page gets up to 2,500 characters of page text
in both baseline and edited contexts. The separately labeled search snippet
gets up to 750 characters. The edit replaces fetched copies of the same owned
page across prompts in place. It preserves rankings, URLs, snippets, local
cards and snippet-only copies. This estimates the effect of reading an edited
page with retrieval fixed. Measuring changes in retrieval or snippets requires
a new search capture.

## Prepare a forced-owner conditional set

Use `prepare` explicitly when testing edits under the condition that the
model reads the owner's pages. This mode uses owner pages and real audit
citations to construct a frozen set.

For a local freeze using Codex's signed-in String connection, set
`SURFACED_STRING_MCP=1` in the repo's local `.env` and use the commands below.
This mode requires the `codex` CLI on `PATH` and a configured, signed-in
String MCP connection.
This uses the signed-in account for page reads, located searches, and listing
pages that need to render in String Browser. For this mode, use a full public
listing URL and a text search location, such as `Brooklyn,New York,United States`.
If an exact browser geolocation is required, the CDP browser path uses
`STRING_API_KEY`. On a server with a String API key, leave the MCP setting off.

### Kian’s audit handoff

Keep audit inputs and output under `cache/raw/` in this checkout so Git ignores
the captured data.

- Export `prompts.json` as the shared `Prompt[]`, with the exact IDs, customer
  query text and tuning/holdout splits used for the audit. Export `real.json`
  as the shared `AnswerRecord[]` with `source: "real"`. Keep every repeat and
  its status, timestamp and original citation URLs. One file can contain both
  engines. Save an independent repeat as `real-repeat.json` if available.
- Include `businesses.json` with the shared canonical `Business[]` for the
  partner and competitors. Send the target business ID, actual search surface,
  locale and String location or coordinates, and the full published owner
  website, Google listing and Yelp business URLs where available. Pass verified
  destinations for expired citation links separately so the original audit
  remains available. For preparation, use a copy of the audit with those
  destinations substituted in `cited_urls`.
- Save this manifest as `prepare-google.json` alongside the exported files.
  Replace the example geography and owner URL with the audited partner’s
  details. Both input paths resolve relative to the manifest.

```json
{
  "id": "brooklyn-baseline",
  "engine": "google_ai_mode",
  "prompts": "./prompts.json",
  "baseline": "./real.json",
  "where": { "location": "Brooklyn, New York, United States" },
  "pages": [
    {
      "url": "https://partner.example/locations/brooklyn",
      "kind": "own_site",
      "business_id": "partner_id"
    }
  ],
  "maxPages": 8
}
```

```sh
node --env-file-if-exists=.env --import tsx src/simulator/cli.ts prepare cache/raw/audit/prepare-google.json \
  > cache/raw/audit/frozen-google.json 2> cache/raw/audit/prepare-google-report.json
CACHE_ONLY=1 node --env-file-if-exists=.env --import tsx src/simulator/cli.ts prepare cache/raw/audit/prepare-google.json \
  > cache/raw/audit/frozen-google-replay.json 2> cache/raw/audit/prepare-google-replay-report.json
```

Make a second manifest with `"engine": "chatgpt"` and use separate filenames
for its frozen set and report. File-based preparation freezes only prompt IDs
with rows for the selected engine. A missing engine or a selected audit prompt
ID missing from the prompt list fails before any String requests. Inline
`prompts` and `baseline` arrays remain supported. They keep the whole prompt
list, can infer a single engine, and accept an empty baseline for exploratory
preparation. Mixed-engine arrays require an explicit engine. Explicit engine
selection appends `-<engine>` to the set ID.

For each prompt, preparation tries owner pages first, then citations from
successful answers for the selected engine, then the located String Google
organic results. Tag owner listings as `google_business_profile` or `yelp`
and give each the canonical `business_id`. Tag reviewed best-of URLs as
`listicle`. Supply full public Yelp business and US Google listing URLs, such
as a Maps place URL or a `www.google.com/maps?cid=…` URL. Expand short Maps
links before handoff. Listing capture uses String Browser and applies browser
geolocation when coordinates are supplied. Use `executeJS: true` on other pages
that need rendering. Signed String search links are resolved using the
destination from String’s redirect response. Unresolved links are reported and
skipped.

The CLI writes a shared `SnapshotSet` to stdout and capture diagnostics to
stderr. Check each prompt’s number of audit rows, scored rows, citation
candidates, captured URLs and their roles (`owner`, `cited`, or `organic` in
priority order). Review failures and check that intended owner pages appear in
the set before editing. Prompts with audit rows but zero scored rows can still
get owner and organic context. A replay miss or an empty prompt context exits
nonzero. Cache entries in `cache/raw/snapshots/` preserve the original capture
time, page URL and editable Markdown. Set `SNAPSHOT_CACHE_DIR` to relocate the
cache and change `SNAPSHOT_CAPTURE_BATCH` for a fresh capture.

Pass the resulting set directly to 2b or `calibrate` with its matching engine.
Use the same audit prompt list and select the intended prompts for the 2b run.

With a saved set and an edited Markdown file, create a run plan like this. Paths
are relative to the plan.

```json
{
  "prompts": "prompts.json",
  "businesses": "businesses.json",
  "baseline": "frozen-google.json",
  "edit": {
    "snapshot_id": "id-from-frozen-index",
    "markdown_file": "edit.md",
    "set_id": "frozen-after"
  },
  "target_business_id": "partner_id",
  "engines": ["google_ai_mode"],
  "orders": 3,
  "seed": 19
}
```

```sh
node --env-file-if-exists=.env --import tsx src/simulator/cli.ts run cache/raw/audit/plan.json \
  > cache/raw/audit/predicted.json
```

The CLI emits both record arrays and the pooled visibility comparison. For
held-out lift, prompt bootstrap intervals, and a paired negative control, use
2b's `runFixTournament()` with the simulator bound to the same registry.
Check coverage before interpreting lift. If a run fails on only one side, the
two rates can reflect different scored rows even with identical shuffle settings.

## Compare saved baselines

The [2a design](2a-design.md#4-calibration-against-the-unchanged-audit) defines
the pooled mention rate, scored-answer denominator, and treatment of missing evidence.

Use `calibrate` as soon as Kian has real records. Save the following JSON as
`calibration-plan.json` beside the input files. All paths resolve relative to
that plan. The `baseline` file is the unchanged organic `SnapshotSet` from
`prepare-organic`. For a conditional comparison use a separate plan with a set
from `prepare`.
The `real` file and optional `real_repeat` file each contain a separate batch of
real `AnswerRecord[]`. Run one plan per engine with its matching frozen set.
Use one registry and match the actual captured surface, locale and search
location before reporting agreement. Calibration uses the audit's supplied
mention IDs. Verify those IDs and the frozen set's engine and audit provenance
before interpreting the result.

```json
{
  "prompts": "prompts.json",
  "businesses": "businesses.json",
  "baseline": "frozen-google.json",
  "real": "real.json",
  "target_business_id": "partner_id",
  "engines": ["google_ai_mode"],
  "orders": 3,
  "seed": 19,
  "split": "holdout"
}
```

```sh
node --env-file-if-exists=.env --import tsx src/simulator/cli.ts calibrate cache/raw/audit/calibration-plan.json \
  > cache/raw/audit/calibration-result.json
```

Use `split: "tuning"` while adjusting the simulator. For the final run, freeze the
settings and use `holdout` (the default). For each engine, `reports` contains
the target counts and signed gap, all named competitors’ rates, coverage, Pearson
correlation, and the underlying simulated records. A target absent on both
sides has a measured zero rate only when matched answers exist. Check
`no_scored_real_prompt_ids` for prompts skipped before generation. Add
`"real_repeat": "real-repeat.json"` for a separately collected reference.
Use `CACHE_ONLY=1` to replay saved generations.

If both baseline arrays already exist, compare them directly without model calls.
Pass the same evaluation split in both files. A third file, `[real-repeat.json]`,
is optional and contains an independent reference repeat. Append
`--target <business-id>` to include target detection for each comparison.

```sh
node --import tsx src/simulator/cli.ts compare real.json simulated-before.json --target pastis
node --import tsx src/simulator/cli.ts compare real.json simulated-before.json real-repeat.json --target pastis
```

`target_detection` appears under `simulated_vs_real` and under
`real_repeat_vs_real` when a repeat is supplied. `calibrate` includes it
automatically per engine using the plan’s `target_business_id`. Saved
comparisons count each distinct question and engine once, even across repeats.
A side is positive if any `ok` answer names the target. A scorable reference
gives a positive or negative label. `no_scorable_real` counts cells with
reference rows and no `ok` answer. `comparison_only` counts cells without
reference rows. For planned questions with no rows on either side of
`calibrate`, see `no_scored_real_prompt_ids`.

On a real-positive question, a scorable comparison that omits the target is a
miss. An absent, abstaining, errored or unknown-status comparison with no
`ok` answer is `unscorable_comparison`. For real negatives, a scorable
comparison yields a false positive or a correct negative, with a separate count
for unscorable comparisons. Recall divides catches by paired scorable positives.
Recovery divides catches by all observed reference positives. Both show their
numerator (`count`) and denominator (`of`), with a null rate when `of` is zero.

In the 30-question Pastis discovery validation, Google named Pastis on two
questions. Haiku missed one and had only abstentions on the other. The report
shows recall of 0/1 and recovery of 0/2. Of the 28 reference negatives, 22 were
correct negatives and six had no scorable comparison. [Public run labels](https://github.com/clarkejayden/surfaced/blob/8101d83/cache/real/pastis-discovery-validation/observations.json)

## Forecast a repeated merchant question

`forecast-repeat` is an opt-in, offline research baseline for one future
scorable Google AI Mode answer under unchanged conditions. Run the included
example from the repository root:

```sh
node --import tsx src/simulator/cli.ts forecast-repeat cache/real/pastis-repeat-forecast/example-plan.json
```

To replay the deployed app’s ten fast-mode Pastis questions, use the [merchant audit example](../cache/real/pastis-repeat-forecast/example-merchant-recheck.json) in place of `example-plan.json`. Its output uses the app’s saved labels, which can include place cards. The [evaluation](../cache/real/pastis-repeat-forecast/README.md#check-against-the-deployed-apps-audit-exports) compares that forecast with the later captured recheck.

Copy the example plan and set these fields. Paths are relative to the plan.

- `exact` points to the audit supplying the latest exact observations. Each
  audit entry has a `prompts` file (an array with `id`, `text` and `intent`)
  and a `records` file (shared real `AnswerRecord[]`). The command uses this
  batch for the exact counts, even when its rows are partial or missing.
- `history` lists the batches supplying the prior, collected as of the
  forecast. Include `exact` once in `history` if its other questions belong
  in the prior. Keep each collection in its own entry so its run indices can
  start at zero. Repeated collections pool by identical question text. Each
  resulting question rate gets equal weight regardless of the number of runs.
  The forecast question's text is excluded across every historical batch,
  including under alternate IDs. Keep the original run indices and capture
  times. Duplicate slots in a batch, repeated history files, and historical
  copies with the same question, run and capture time are rejected. IDs must
  keep the same text. Text aliases must agree on intent, and ambiguous
  case/whitespace variants or duplicate text within a batch are rejected.
- `scope` declares one common audit area (location, coordinates/radius and
  language as applicable), `training_pool` (merchant/profile and question
  cohort), `venue_ids` (canonical IDs scored in every batch), and
  `mention_definition`. Verify the scope against existing batch metadata and
  the scoring registry before combining files. Shared records alone cannot
  establish geography, profile, roster coverage, session settings, label
  rules, or whether a re-export was relabeled or retimestamped. Use separate
  plans for different scopes. Real ChatGPT rows in a mixed export are ignored.
- Use `text_only` for uniformly text-scored labels, as in the research
  example. For standard audit exports that count a name in prose or on a
  place card, use `exported_mentions` consistently for every input. The
  command reads saved labels and identifies the resulting event as an exported
  mention that may include cards. Keep the same label rule across all batches.
- Optionally select `question_ids` from the exact prompt file and `venue_ids`
  from the scope. Omitting either selection includes all IDs in that list.
  Selections limit the output and leave the historical pool intact.

The JSON report includes `exact.recorded`, `exact.scorable`, `exact.mentions`,
and the prior probability and contributing question counts. Only `ok` answers
enter the scorable denominator. A scorable answer with no mention contributes
a genuine zero. The prior averages the per-question rates for matching intents
plus one vote from the all-intent mean, following the [sealed method and
evaluation](../cache/real/pastis-repeat-forecast/README.md). With one other
scorable question, its rate is the prior, even at 0 or 1. `repeat_forecast`
weights the prior as two pseudo-answers. `history_only` returns the prior
when the exact audit has no scorable answer. `insufficient_data` returns a
null probability when there are no other scorable historical questions.

The benchmark enriched a same-day Meatpacking sample with previously positive
questions. Both Pastis-only Brier comparison intervals included zero. Use this
baseline for unchanged merchant reruns. Website-edit lift requires separate
evidence, and performance on new questions remains unmeasured.

## Replays and live reference collection

The [Pastis homepage experiment](../cache/real/pastis-paired-edit/README.md) replays an unchanged page, a group-dining FAQ, and an irrelevant footer in the dashboard. It includes matched counts for all three arms and the held-out questions.

The [Terra pilot](../cache/real/pastis-terra-pilot/README.md) fixes four queries before the reference audit. The packet includes an independent String evidence receipt and a runner for Kian’s live-search API path.

## Baseline accuracy before running edit experiments

Use the [unchanged-site acceptance test](../cache/real/pastis-replication/baseline-gate/README.md) for the measured Pastis result, the proposed practical tolerance, and the Google-versus-Google comparison. Fix the tolerance according to the smallest change an owner would act on, before looking at a new evaluation. [Equivalence testing and choosing bounds](https://lakens.github.io/statistical_inferences/09-equivalencetest.html)

### First retrieval experiment

1. **Use the current 25 questions for diagnosis.** For every prompt where Google mentions the venue, check whether it appeared in the independently frozen listings, ordinary result snippets, or fetched page text. For false positives, inspect which source led to the recommendation. Apply the same identity matcher to all venues. Keep answer-text mentions and place cards as separate outcomes.
2. **Change retrieval alone.** On tuning questions, compare today’s search with the same search plus a separately queried local places index. Use the unbranded query, the same coordinates, and the same collection window. Deduplicate by place ID or verified location. In a separate arm, fetch six eligible organic pages instead of three. Log actual results and readable pages. A larger cap cannot recover listings the provider never returns. Freeze inputs, keep Haiku and shuffled orders fixed, and measure source recall, precision and downstream mention predictions across the full restaurant panel.
3. **Choose one candidate before testing.** If candidates are missing, improve the source channels. If the right venues are in the evidence but the answer chooses the wrong ones, compare a simple candidate-ranking rule and one generator change on identical snapshots. Keep Google's audit answers, observed cards and citations out of independent retrieval. They are useful for diagnosing misses after scoring.
4. **Run a fresh, unbranded panel.** Start with 25–50 previously unused questions as a feasibility check. Hold whole intent variants together when splitting development and evaluation, and repeat the real audit on a later day. Measure each engine separately. Use representative prompts for the main bias and Brier scores. Report a deliberately positive-enriched set separately for recall. Keep false positives visible on the representative set and score competitors too.
5. **Test whether edits transfer.** Once the unchanged system meets its gate, preregister the predicted direction and size for a specific edit. Compare the edit to an irrelevant footer on matched scorable runs, then verify with an owner-approved published change and fresh unbranded audits after indexing. Repeat on other changes and businesses before using simulated lift for decisions. A simulator that gets today’s average right can still get the effect of an edit wrong.

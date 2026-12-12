# Pastis · four-question Terra pilot

Four proposed restaurant discovery questions were frozen before collecting any Terra answers. Two cover NYC and two cover the Meatpacking District. The live arm uses Kian's OpenAI Responses web-search audit. The simulator reads only independently retrieved String evidence. Both arms select `gpt-6.1-terra`. This pilot can check the collection path and reveal individual misses. It is too small for an accuracy claim about ChatGPT or restaurants generally.

## What exists

[The capture receipt](freeze-receipt.json) records the prompt and evidence hashes, collection times, and coverage. String returned 16 ordinary results across four questions, 12 local cards, and 6 fetched page texts. The two neighborhood questions rely on result snippets and cards. Retrieval used a 16 km radius around the Meatpacking District. The audit uses the OpenAI tool's approximate NYC location. These are different location controls.

The exact frozen text is in the collecting checkout under `cache/raw/pastis-terra-pilot/frozen.json`. Full third-party pages and raw provider caches stay in ignored storage. To reproduce the original comparison on another machine, copy that file privately and verify its hash against the receipt. A new capture on another machine may yield different pages.

## Run from the repo root

With dependencies installed and the project OpenAI credential provided to the process, collect the eight API answers. A cached answer is reused for the same query, model and run. A valid answer requires a completed web search and a public URL citation. Partial collection writes a separate file and preserves any complete reference.

```sh
pilot=cache/real/pastis-terra-pilot
raw=cache/raw/pastis-terra-pilot
node --import tsx "$pilot/record-reference.mjs" --live
```

Use the exact frozen evidence and a complete set of eight matching reference records. If Kian already collected these questions, verify the model, query texts, prompt IDs and run numbers before placing his shared-format records at `$raw/api-reference.json`. Keep ChatGPT website observations in a separate file and label their interface and model.

```sh
OPENAI_MODEL=gpt-6.1-terra SIMULATOR_GPT_MODEL=gpt-6.1-terra \
  node --import tsx src/simulator/cli.ts calibrate "$pilot/calibrate.json" > "$raw/comparison.json"
```

Report the observed and simulated counts and denominators for Pastis and the competitors, per question. The fixed registry is from the restaurant audit and contains some noisy compound names. Do not treat unknown venues as individually validated competitors. Keep failures and abstentions visible. The four questions and two shuffled orders are fixed before scoring.

## Capture a new independent evidence batch

Use a fresh batch label in a separate copy of the capture manifest when deliberately refreshing evidence. Save in a separate checkout or directory to preserve the previous freeze. On a fresh checkout, the following rebuilds the pilot from the manifests using a signed-in String MCP connection.

```sh
pilot=cache/real/pastis-terra-pilot
raw=cache/raw/pastis-terra-pilot
mkdir -p "$raw"
SURFACED_STRING_MCP=1 node --import tsx src/simulator/cli.ts capture-organic "$pilot/capture.json" > "$raw/searches.tmp" &&
  mv "$raw/searches.tmp" "$raw/searches.json"
node --import tsx src/simulator/cli.ts prepare-organic "$pilot/prepare.json" > "$raw/frozen.json"
```

## ChatGPT retrieval A/B

[The dedicated Places receipt](places-receipt.json) records four live String MCP `web_access_search` requests with `searchType: "places"`, the unchanged queries, and the original coordinates (40.7406, −74.008, 16 km). Both AI options were disabled. All four returned 20 places on December 12, 2026. All 20 per query met the same structural rule: a short name, address and category, a public Google Maps CID, and a unique Maps URL and normalized name/address within that query. The first five by provider rank were frozen before audit collection. The ignored raw response verifies the counts and receipt hashes locally. The curated receipt can verify its content and exact inputs independently when transferred without the raw response.

| Query | Returned / usable / frozen | Original sources | Added sources | Pastis in source text, original → augmented |
| --- | ---: | ---: | ---: | --- |
| NYC date night | 20 / 20 / 5 | 8 | 3 | No → no |
| NYC group dinner | 20 / 20 / 5 | 8 | 2 | No → no |
| Meatpacking lunch | 20 / 20 / 5 | 8 | 2 | No → yes |
| Near the Whitney | 20 / 20 / 5 | 4 | 2 | No → no |

Eleven of the 20 frozen listings already had the same Maps URL in their query's baseline and were omitted from the augmentation without backfilling. Seven of the nine added listings introduced a literal listing name absent from that query's original source text. The existing scoring registry matched two newly covered query–venue pairs, One if by Land, Two if by Sea for NYC date night and Pastis for Meatpacking lunch. Pastis ranked fourth for lunch and sixth near the Whitney. These are retrieval measurements. ChatGPT mention agreement still needs the matched Terra answers.

With dependencies installed and a project-scoped `OPENAI_API_KEY` already in the process environment, run from the repo root. The app's optional `OPENAI_BASE_URL` supports its development gateway.

```sh
node --import tsx cache/real/pastis-terra-pilot/run-ab.mjs --live
```

Supply a privately transferred exact file with `--baseline /path/to/frozen.json` or put it at the original ignored path. The runner also reconstructs the exact file from the privately transferred `searches.json` when its bytes reproduce the original receipt hash. With neither file, add `--capture-new` to the same command and sign in to String MCP in Codex. This freezes a fresh ordinary search batch with its own hashes and `captured-new` label under ignored storage. That run uses the dated, committed Places arm and fresh ordinary results, so record it as a distinct comparison with mixed retrieval dates. It has its own answer caches.

The runner verifies both evidence sets before reading audit results. For each of the two seeds derived from the original seed and run index, both simulators receive the same full original sources in the same order and with identical citation indices. The augmented arm appends new Places cards in provider rank order. The append position is fixed and is part of this treatment. Each added card cites its canonical Maps entry. The source count change does not affect the baseline's shuffle or truncate its text.

Live mode makes up to eight audit POSTs with completed NYC web search and public URL citations required for scoring, and up to eight tool-free Terra generations per simulator arm. Transport failures get one attempt per slot per invocation. Reruns reuse matching request and generation caches. The runner validates the audit via those query-, run- and model-keyed caches. A stand-alone answer export without those inputs is insufficient for this A/B runner. The OpenAI audit observes the web-search API and has its own approximate NYC location. The consumer ChatGPT product has no observations in this experiment.

Use `--verify` for source comparison and `--replay` for offline answer replay. Use the same baseline option on subsequent runs. Replay accepts a partial cache and reports absent slots as missing. A live run exits nonzero if fewer than eight triplets are scorable. Ignored `ab-report.json` or `ab-report.partial.json` gives per-prompt and pooled counts, probabilities among scored answers, and errors, missing slots and abstentions. Per-venue absolute probability errors and their changes use only the run keys with all three arms scored. The per-prompt report also checks which audit-mentioned registry venues appear in each evidence set. Scoring uses the existing fixed registry, including its imperfect aliases. The companion ignored answer file retains raw answers and citations. An incomplete replay leaves a previous complete reference and report intact.

For each venue, `acrossPrompts` reports two measures on a 0–1 scale. Mean absolute error measures how far each predicted mention rate falls from its audit rate. The Brier score measures the squared error of the predicted probability against each live yes/no outcome. Both give each question with matched runs equal weight, and lower values mean closer predictions. A simulator that recommends Pastis on all the wrong questions can still match the pooled rate exactly. With four questions and two repeats these scores are descriptive.

```sh
node --import tsx --test cache/real/pastis-terra-pilot/ab.test.mjs
```

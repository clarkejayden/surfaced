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

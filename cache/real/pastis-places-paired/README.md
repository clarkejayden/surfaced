# Pastis Google AI Mode evidence experiment

Independently ranked Places cards improved source coverage on the unchanged site. They also increased the panel’s mean per-question venue mention-rate error by 2.42 percentage points in the Claude Haiku 5.5 answers. Keep this source strategy experimental. See the [frozen protocol](protocol.md) for prompt selection and scoring rules.

## Results

All ten String requests returned listings. Nine supplied five usable cards and one supplied a single card, for 46 additional sources. Across the fixed eleven-venue panel, evidence coverage on Google-positive question–venue pairs increased from **2/13 to 6/13**. Presence in the evidence on Google-negative pairs increased from **6/97 to 9/97**. For Pastis specifically, source recall rose from **0/1 to 1/1**, and false inclusions rose from **2/9 to 3/9**.

| Answer metric | Original sources | With Places |
| --- | ---: | ---: |
| Confirmed Haiku answers | 30/30 | 29/30 |
| Haiku abstentions | 0 | 1 |
| Failed or unattempted runs | 0 | 0 |
| Pastis mentions in all confirmed Haiku answers | 3/30 | 5/29 |
| Panel mean absolute error on 29 matched triples, 10 questions | 7.73 pp | 10.15 pp |
| Panel mean absolute error on 27 triples, nine questions with all three runs | 7.07 pp | 7.74 pp |

The 30 sealed Google answers contained one Pastis mention, on the group-dinner question’s run 1. The treatment abstained on that run and recommended Pastis on the other two runs for the question. Pastis recall is undefined on the matched triples because none contains a Google Pastis mention. False-positive questions on those triples rose from 1/10 to 2/10. Using all three Google observations to classify each question, Pastis question-level recall rose from 0/1 to 1/1, while false positives stayed at 1/9 in both arms. This additional view uses the same matched Claude runs and retains the Google evidence lost in the triple join.

The complete-question sensitivity result was +0.67 pp. In the primary comparison, equal-question error rose most for Sirrah, Serafina Meatpacking and Pastis (+10 pp each) and fell for RH Rooftop Restaurant (−3.33 pp). The batch covers ten previously collected questions at one location and has just one Google-positive question for Pastis. Google runs were collected earlier in the day. Run number only aligns coverage across surfaces. These descriptive results measure this source bundle on this batch.

## What changed

The first two questions in each of five replication intents were selected by file order. The baseline uses the original frozen localized search sources. The treatment keeps those pages byte for byte and appends up to five Places cards, in String's returned order. Cards contain the listed name and any category, address or hours. Their citations use the supplied site URL or Maps fallback. Website pages were not fetched for this treatment. The model gets no Google AI Mode outputs, citations, place cards or venue registry.

Both arms call the existing Google AI Mode adapter for `claude-haiku-5-5`, using the public Anthropic endpoint, API version `2026-10-21`, structured passage citations, 4,096 maximum output tokens and API-default sampling. The simulator uses seed 19 to shuffle original sources per question and repeat. Anthropic does not receive a sampling seed. The optional `appendedSourceIds` preserves source indices and passage IDs in the common prefix. There are three repeats per question per arm, with 60 requests, zero retries and a separate request cache. A cache-only check reproduced all 30 selected historical Haiku records, including their answer text and canonical mentions. The primary comparison uses freshly generated baseline and candidate rows from the same session. The 75-file raw Google set and the published reference export match the original freeze hashes.

## Reproduce

From the repo root with Python 3, the public result replay requires no credentials, network, Node packages or private pages.

```sh
python3 cache/real/pastis-places-paired/score.py
python3 cache/real/pastis-places-paired/score.py | diff - cache/real/pastis-places-paired/results.json
```

The source manifest records retrieval ranks, URLs, available canonical names and exact content hashes. The observation file holds only statuses and panel labels. The scorer joins the three surfaces by prompt and repeat. Each question contributes equally, with each panel venue weighted equally within a question.

For full local replay, use Node with the repo dependencies and the private artifacts. On the collection Mac, the files are already in the paths below. `replay` verifies output from the prospective request cache, including valid abstentions. A request-level cache miss for a previously failed row reproduces the missing measurement. `historical` verifies the historical request identities and answers against the original frozen text.

```sh
packet=cache/real/pastis-places-paired
orig="$HOME/.codex/worktrees/2a-iteration/surfaced/cache/raw/pastis-replication"
node --import tsx "$packet/run.ts" historical "$orig"
node --import tsx "$packet/run.ts" replay "$orig"
python3 "$packet/score.py" --export cache/raw/pastis-places-paired/live.json | diff - "$packet/results.json"
```

To rebuild the candidate, `prepare` uses ten private response files named `cache/raw/pastis-places-paired/<prompt-id>.json`. Each wraps the signed-in String `web_access_search` structured `places` field as `{args, captured_at, status, places}`. Request the exact checked-in prompt with `searchType: "places"`, `language: "en"`, `location: "Meatpacking District, New York, NY"`, and `coordinates: {latitude: 40.7406, longitude: -74.008, radius: 1000}`. Live search is time-dependent. Preserve these files for byte-for-byte replay. In a fresh experimental cache with authorized API access, use the two commands below. The live runner writes a one-use marker to prevent accidental duplicate spend in that cache.

```sh
node --import tsx "$packet/run.ts" prepare "$orig"
python3 "$packet/with-key.py" node --import tsx "$packet/run.ts" live "$orig"
```

Keep the original and supplemental captures, candidate snapshot set, raw answers and generated response cache under Git-ignored `cache/raw/`. The Keychain launcher exposes the key only through the model child process environment.

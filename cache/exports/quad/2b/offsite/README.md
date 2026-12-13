# Quad off-site lift test (ChatGPT lane)

In the ordinary-search simulator (PR 58) the AI answers from the pages its own Google searches return. Those searches never return joinquad.ai, so homepage edits change nothing. This test adds one disclosed Quad mention to the third-party pages they do return, and measures how often ChatGPT then names Quad.

## Results

All three channels together (Reddit, Quora, club directories), on the 20 held-back questions:
- named in 1 of 32 answers before, 24 of 40 after: **+56.9 points** (95% range 35.1 to 76.5);
- neutral reply naming no business, on the same pages: +0.3 (−0.2 to 1.5);
- verdict real, no warnings.

On the 30 tuning questions:

| Version | Lift | 95% range |
|---|---|---|
| FAQ on Quad's homepage | +0.0 | 0.0 to 0.0 |
| Replies in r/columbia threads | +18.5 | 3.8 to 35.6 |
| An answer on Quora | +25.9 | 10.3 to 43.4 |
| Listings on club directories and guides | +22.8 | 7.7 to 39.7 |
| All three together | +50.0 | 31.0 to 67.5 |

Placement check (all three, all 50 questions):

| Placement | Lift | 95% range |
|---|---|---|
| Top of the page | +52.6 | 38.5 to 66.7 |
| Middle | +52.5 | 38.5 to 66.5 |
| End of what the AI reads | +53.4 | 39.4 to 67.5 |
| After the whole page | +48.8 | 34.7 to 63.7 |

Files: `chatgpt/summary.json`, `chatgpt/records.json` (labels and cited hosts, no answer text) and `chatgpt/placement.json`.

## What it assumes

- The edited pages are those whose body the capture fetched (top three organic results): 13 on-topic r/columbia threads, 3 Quora pages and 6 club directories or guides, chosen by rule in `src/eval/quad-offsite-lift.ts` before any answer was generated. One of them appears in 52 of 90 tuning and 31 of 60 held-out searches.
- A new reply doesn't change which pages search returns.
- The simulated AI often declines to recommend anything (68 of 150 answers at baseline); counting declines as "not named", the held-out lift is +38.3 points.
- The simulator has not been checked against a case where real AI names Quad, so it may react more strongly than the real engines.

## Rerun

From the repository root, with String through the proxy (`STRING_KEY_VIA_PROXY=1 NODE_USE_ENV_PROXY=1`):

```sh
mkdir -p cache/raw/organic-2b
npx tsx src/simulator/cli.ts capture-organic cache/exports/quad/2b/offsite/capture.json > cache/raw/organic-2b/captures.json
npx tsx src/simulator/cli.ts prepare-organic cache/exports/quad/2b/offsite/prepare.json > cache/raw/organic-2b/frozen.json
OPENAI_API_KEY=... npx tsx src/eval/quad-offsite-lift.ts cache/raw/organic-2b/frozen.json chatgpt
OPENAI_API_KEY=... npx tsx src/eval/quad-offsite-lift.ts cache/raw/organic-2b/frozen.json chatgpt --placement
```

The capture (150 searches with page reads, December 13, 2026) cost $0.31 of String credit. A fresh capture returns different pages, so its numbers will differ. With this capture and the simulator cache, both runs reproduce these files with no model calls (`CACHE_ONLY=1`). The Google AI Mode lane needs `ANTHROPIC_API_KEY`.

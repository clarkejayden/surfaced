# A ChatGPT lane built from ChatGPT's own searches (Quad)

Kuljot's ordinary-search simulator (PR 58) reads Google's results. That suits Google AI Mode, but real ChatGPT runs its own searches. This folder rebuilds the ChatGPT lane from those searches and checks the unedited simulator against real ChatGPT answers.

## Why
Real ChatGPT (Quad's Dec 12 audit, 150 answers) cited 494 pages. Only **8** of them are among the Google pages the ChatGPT simulator read for the same questions. Only **9%** of the businesses real ChatGPT named appear anywhere on those pages (LionHub was missing 72 times). Reworded instructions (`SIMULATOR_PROMPT=broad`) cut refusals from 68 to 7 of 150, but couldn't fix that.

## What was built
- **`capture-chatgpt`** (`src/simulator/capture-chatgpt.ts`) asks OpenAI's web search tool each question, using the same model and New York location as the real audit. It keeps every source the search consulted, not only the cited ones: opened pages first, then results. It reads up to 8 per question through String and writes the same `organic-slots-v1` batch format as `capture-organic`. That means `prepare-organic`, the simulator and the lift tests work on it unchanged.
- **Manifests:** [capture.json](capture.json) and [prepare.json](prepare.json).
- **Capture:** 150 searches (50 questions × 3), all ok, 8 sources each, with page text read for 7.97 per question on average. The raw capture is in `cache/raw/chatgpt-2b/`, which is gitignored.

## Results
Unedited simulator vs the real ChatGPT answers. Full numbers are in [summary.json](summary.json).

| | Google pages (broad prompt) | ChatGPT's pages, default prompt | ChatGPT's pages, broad prompt | Two real runs (ceiling) |
|---|---:|---:|---:|---:|
| Real citations on the simulator's pages | 8 of 494 | 196 of 494 | 196 of 494 | |
| Real names that appear on those pages | 9% | 36% | 36% | |
| Names in common | 5% | **24%** | 22% | 45% |
| Simulator names that real ChatGPT also gave | 37% | **60%** | 53% | 60% |
| Real names the simulator found | 5% | **27%** | 25% | 60% |
| Names per answer (real 4.8) | 0.6 | 1.4 | 1.4 | |
| Questions declined | 7 of 150 | 27 | 0 | 0 |

- On ChatGPT's own pages the simulator gets about half of the agreement two real runs have, up from about a tenth on Google's pages.
- What it names is as often real as a second real answer would be: 60% against 60%.
- It still names fewer businesses than real ChatGPT, partly because it's capped at five.
- Quad is named in 0 of 300 simulated answers, matching 0 of 150 real ones.

## What this means for the off-site fix
ChatGPT's searches for Quad's questions return 1,200 page copies. **912 are on columbia.edu**, plus Wat2Do, LionHub and app-store listings (83 copies across Google Play and the App Store). **Reddit and Quora: 0.** Only one club guide appears: Her Campus, 12 copies.

So the off-site test's channels (r/columbia, Quora, club directories) are almost invisible to ChatGPT for these questions. The **+56.9** measured on Google's pages doesn't carry over to ChatGPT. The lift test wasn't re-run here, since only the Her Campus page could be edited. For ChatGPT, the pages that matter are official Columbia directories, the event platforms, and app-store listings.

The off-site result may still hold for Google AI Mode, whose evidence is Google's pages. That lane is untested until there's a model key.

## Reproduce
```sh
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 OPENAI_API_KEY=... \
  npx tsx src/simulator/cli.ts capture-chatgpt cache/exports/quad/2b/chatgpt-lane/capture.json > cache/raw/chatgpt-2b/captures.json
npx tsx src/simulator/cli.ts prepare-organic cache/exports/quad/2b/chatgpt-lane/prepare.json > cache/raw/chatgpt-2b/frozen.json
[SIMULATOR_PROMPT=broad] npx tsx src/eval/sim-vs-real.ts cache/exports/quad cache/raw/chatgpt-2b/frozen.json chatgpt
```

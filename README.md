# Surfaced

AI visibility and accuracy sandbox for local businesses. Shows what Google AI Mode
and ChatGPT say about a business, why competitors get recommended instead, which
facts the AI gets wrong, and tests fixes in a simulator instead of waiting weeks
for reindexing.

Hackathon build. Venue: Bilt NYC, 837 Washington Street (Meatpacking District).
Netlift Track: 1st Place Winners

## Layout

| Path | What | Owner |
| --- | --- | --- |
| `prompts/` | Prompt grid, accuracy questions and their rules (`prompts/RULES.md`) | Everyone |
| `src/shared/` | Shared types: the answer record, snapshots, the `simulate()` interface, progress events | Everyone (change by agreement) |
| `src/scoring/` | The one scoring script: name matching, headline mention rate, metrics behind it | Everyone (change by agreement) |
| `src/engines/` | String client (fetch, search, places, Google AI Mode with location, redirect-link resolution); ChatGPT (String endpoint opt-in, OpenAI web search fallback); cached `askEngine()` | Kian (1) |
| `src/pipeline/` | Onboarding, roster and name discovery, audit, paragraph tracing, dashboard builder, live run | Kian (1, 3) |
| `src/simulator/` | `simulate()` stub, paired-shuffle and edited-snapshot helpers | Kuljot (2a), Jayden (2b) |
| `src/engines/` | String client (fetch, search, Google AI Mode with location); ChatGPT stub | Kian (1) |
| `src/simulator/` | [2a design and 2b handoff](docs/2a-design.md) · [Simulator commands](docs/2a-simulator.md) | Kuljot (2a) |
| `src/simulator/` | `simulate()`, paired-shuffle and edited-snapshot helpers. [2a design and 2b handoff](docs/2a-design.md) · [Simulator commands](docs/2a-simulator.md) | Kuljot (2a), Jayden (2b) |
| `src/cache/` | File cache so the demo runs without live API calls (`CACHE_ONLY=1`) | Everyone |
| `netlify/server/` | Netlify Server entry: run API and WebSocket progress feed; sample replay without keys | Kian (1) |
| `web/` | Owner dashboard (Vite + TypeScript), see `web/README.md` | Kian (UI/UX) |
| `scripts/` | Local dev server, `npm run onboard -- "Name"`, `npm run sample` | Kian |
| `cache/` | Cached results, by namespace | Everyone |

## Getting started

```bash
npm ci
npm run typecheck
npm test
npm run dev        # dashboard + API on http://localhost:8888 (sample data without keys)
npm run onboard -- "Pastis"   # live fast-mode run from the terminal (needs STRING_API_KEY)
```

## Deploy (Netlify track)

`netlify.toml` builds `web/` to `web/dist`; every other path goes to Netlify Server
(`netlify/server/index.ts`), which runs onboarding and streams progress over WebSockets.
Set `STRING_API_KEY` (and `OPENAI_API_KEY`) in the site's environment variables. Without
keys the site still works and replays the sample run. Netlify Server is in Early Access;
local builds need Netlify CLI 27.17.0 or later (`netlify dev`).

Copy `.env.example` to `.env` and fill in the keys.

In a Claude Code cloud session the String key can be a network secret instead of an
environment variable: add it for `*.usestring.ai` (Bearer, `Authorization` header),
leave `STRING_API_KEY` unset and set `STRING_KEY_VIA_PROXY=1`. The proxy adds the
header after each request leaves the container, so the key never appears in the
session. TypeScript by default; some Python
is fine for isolated pieces as long as it reads and writes the shared JSON records.

## Simulator (2a)

Run the synthetic demo once to populate the cache. Both commands run without credentials.

```sh
node --import tsx src/simulator/cli.ts demo
CACHE_ONLY=1 node --import tsx src/simulator/cli.ts demo
```

Fresh 2a simulations default to Claude Haiku 5.5 for `google_ai_mode` and
`gpt-6.1-terra` for `chatgpt`. Both generate recommendations from frozen pages.
For existing GPT-4.1 mini cache entries, set `SIMULATOR_GPT_MODEL=gpt-4.1-mini`
and `CACHE_ONLY=1`. Set
`SIMULATOR_GOOGLE_PROVIDER=gemini` to generate with Gemini or replay saved Gemini
results. Copy `.env.example` to `.env` and fill in the keys for the fresh paths
you use. See the [simulator commands](docs/2a-simulator.md) and
[held-out calibration plan](docs/2a-provider-plan.md).
[provider plan and ChatGPT Search model status](docs/2a-provider-plan.md#chatgpt-search-model-status-on-december-12-2026). Jayden can use the
[Pastis baseline and editable 2b handoff](cache/real/pastis-organic/README.md).

## Secrets

Never commit API keys or the Bilt track guide PDF (it contains a client secret).
Keys go in environment variables only (`STRING_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`).

For ordinary visibility prediction, use `npm run simulator -- predict <plan.json>` with the business’s approved questions and geography. The dashboard’s homepage edit test assumes homepage exposure. [Simulator commands and Quad example](docs/2a-simulator.md#predict-ordinary-visibility)

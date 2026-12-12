# Surfaced

AI visibility and accuracy sandbox for local businesses. Shows what Google AI Mode
and ChatGPT say about a business, why competitors get recommended instead, which
facts the AI gets wrong, and tests fixes in a simulator instead of waiting weeks
for reindexing.

Hackathon build. Venue: Bilt NYC, 837 Washington Street (Meatpacking District).

## Layout

| Path | What | Owner |
| --- | --- | --- |
| `prompts/` | Prompt grid, accuracy questions and their rules (`prompts/RULES.md`) | Everyone |
| `src/shared/` | Shared types: the answer record, snapshots, the `simulate()` interface, progress events | Everyone (change by agreement) |
| `src/scoring/` | The one scoring script: name matching, headline mention rate, metrics behind it | Everyone (change by agreement) |
| `src/engines/` | String client (fetch, search, places, Google AI Mode with location, redirect-link resolution); ChatGPT (String endpoint opt-in, OpenAI web search fallback); cached `askEngine()` | Kian (1) |
| `src/pipeline/` | Onboarding, roster and name discovery, audit, paragraph tracing, dashboard builder, live run | Kian (1, 3) |
| `src/simulator/` | `simulate()` stub, paired-shuffle and edited-snapshot helpers | Kuljot (2a), Jayden (2b) |
| `src/cache/` | File cache so the demo runs without live API calls (`CACHE_ONLY=1`) | Everyone |
| `netlify/server/` | Netlify Server entry: run API and WebSocket progress feed; sample replay without keys | Kian (1) |
| `web/` | Owner dashboard (Vite + TypeScript), see `web/README.md` | Kian (UI/UX) |
| `scripts/` | Local dev server, `npm run onboard -- "Name"`, `npm run sample` | Kian |
| `cache/` | Cached results, by namespace | Everyone |

## Getting started

```bash
npm install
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

Copy `.env.example` to `.env` and fill in the keys. TypeScript by default; some Python
is fine for isolated pieces as long as it reads and writes the shared JSON records.

## Secrets

Never commit API keys or the Bilt track guide PDF (it contains a client secret).
Keys go in environment variables only (`STRING_API_KEY`, `OPENAI_API_KEY`).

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
| `src/engines/` | String client (fetch, search, Google AI Mode with location); ChatGPT stub | Kian (1) |
| `src/simulator/` | `simulate()` stub, paired-shuffle and edited-snapshot helpers | Kuljot (2a), Jayden (2b) |
| `src/cache/` | File cache so the demo runs without live API calls (`CACHE_ONLY=1`) | Everyone |
| `netlify/server/` | Netlify Server entry: run API and WebSocket progress feed | Kian (1) |
| `web/` | Owner dashboard (placeholder) | Kian (UI/UX) |
| `cache/` | Cached results, by namespace | Everyone |

## Getting started

```bash
npm install
npm run typecheck
npm test
```

Copy `.env.example` to `.env` and fill in the keys. TypeScript by default; some Python
is fine for isolated pieces as long as it reads and writes the shared JSON records.

## Secrets

Never commit API keys or the Bilt track guide PDF (it contains a client secret).
Keys go in environment variables only (`STRING_API_KEY`, `OPENAI_API_KEY`).

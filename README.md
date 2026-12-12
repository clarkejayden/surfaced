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
| `src/simulator/` | [2a design and 2b handoff](docs/2a-design.md) · [Simulator commands](docs/2a-simulator.md) | Kuljot (2a) |
| `src/cache/` | File cache so the demo runs without live API calls (`CACHE_ONLY=1`) | Everyone |
| `netlify/server/` | Netlify Server entry: run API and WebSocket progress feed | Kian (1) |
| `web/` | Owner dashboard (placeholder) | Kian (UI/UX) |
| `cache/` | Cached results, by namespace | Everyone |

## Getting started

```bash
npm ci
npm run typecheck
npm test
```

Run the synthetic demo once to populate the cache. Both commands run without credentials.

```sh
node --import tsx src/simulator/cli.ts demo
CACHE_ONLY=1 node --import tsx src/simulator/cli.ts demo
```

Fresh 2a simulations use Gemini for the `google_ai_mode` target and OpenAI for
`chatgpt`. The [Claude Haiku provider plan](https://github.com/clarkejayden/surfaced/blob/8e887aafbc4e885a4b91f8107045e31c70c5cd27/docs/2a-provider-plan.md)
describes a pending adapter for `google_ai_mode`. Copy `.env.example` to `.env`
and fill in the keys for the live paths you use. See the
[simulator commands](docs/2a-simulator.md) for preparation and calibration.

## Secrets

Never commit API keys or the Bilt track guide PDF (it contains a client secret).
Keys go in environment variables only (`STRING_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`).

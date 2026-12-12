# Workstreams 1 (pipeline and audit) and 3 (owner dashboard): decisions

Written 2026-12-12 by Kian's session. Lists what was built, what was checked live, and
what 2a and 2b can rely on.

## What a live run does (fast mode)

1. **Find the business**: String `searchType: "places"` at the venue's coordinates; the
   place whose name best matches what the owner typed (word overlap ≥ 0.5). Its website
   becomes the business's domain (listing hosts such as Yelp, Resy and Instagram are never
   treated as the business's own domain).
2. **Competitors**: the Places results for "restaurants" and "bars" nearby (up to 40).
3. **Own site**: fetched through String (JS rendered, readable Markdown) and frozen as an
   `own_site` `Snapshot` in `cache/snapshots` for 2a.
4. **Audit**: 10 fast-mode prompts × 1 engine (AI Mode; ChatGPT if it's the only key) ×
   `FAST_RUNS` (default 1), 10 calls in parallel. Full mode: 50 prompts × both engines × 3.
5. **Parse**: names from AI Mode's place cards and bold list items join the roster, then
   every answer is matched with the shared `findMentions()`. Parsing runs after all
   answers are in, so a business named late still counts in earlier answers.
6. **Score and build** `DashboardData` with the shared `scoreVisibility()`.

Every engine answer is cached in `cache/real` (key: engine, query, location, run), so a
rehearsed run replays with `CACHE_ONLY=1`. ChatGPT uses a new cache key scoped
to the configured OpenAI model and String opt-in. For an independent OpenAI
search reference, leave `STRING_CHATGPT` unset and use a fresh `CACHE_DIR` with
`CACHE_ONLY` unset. The OpenAI audit requires a completed live web search,
keeps the approximate NYC location and defaults to `gpt-6.1-terra` when
`OPENAI_MODEL` is blank or unset.

## Checked live (keyless String, 2026-12-12)

- `/fetch` Markdown and the `x-status-code` header: works.
- Google search results: **URLs come back as String redirect links**
  (`request.usestring.ai/v1/search/link/…`, 302 to the real page). `resolveLink()` now
  resolves them for results, place cards and AI Mode sources; without this, citation rates
  and domain matching would always be zero.
- Keyless refuses `engine`, `country`, `location`, `coordinates` and `searchType`; the
  client sends those only when `STRING_API_KEY` is set.
- Not yet checked (needs a key): AI Mode responses, Places search, String's ChatGPT
  endpoint (opt-in with `STRING_CHATGPT=1`), OpenAI web search. Response fields follow
  String's OpenAPI spec and OpenAI's Responses API.
- Node's built-in fetch ignores `HTTPS_PROXY`: in cloud sessions run with
  `NODE_USE_ENV_PROXY=1` (the `dev:server` and `onboard` scripts do).

## Paragraph tracing (for 2b's `outdated` and `conflated` labels)

- **AI Mode** returns the quoted passage per citation (`Citation.snippet`), which is the
  trace itself.
- **ChatGPT**: `traceClaim(claim, pages, mustMention)` in `src/pipeline/trace.ts` scores
  each paragraph of the fetched cited pages by word overlap with the claim and returns
  `{ url, paragraph, score }`. Deterministic, no LLM.

## The dashboard contract

`DashboardData` in `src/pipeline/dashboard.ts`. Optional sections for the other
workstreams: `facts` and `accuracy` (2b), `fixes` (2b, with predicted lift from 2a) and
`simulation` (the before and after on held-out prompts). Labels match `AccuracyLabel`.
The sample (`src/fixtures/sample-dashboard.ts`) is a made-up restaurant with made-up
answers, run through the real parser and scoring; the UI always labels it as sample data.

## Netlify track

- Static dashboard from `web/dist`, everything else to Netlify Server
  (`netlify/server/index.ts`): `POST /api/runs`, the WebSocket live feed, `GET /api/sample`.
- Netlify Server code is bundled and read-only (writes only to `/tmp`), so prompts are
  imported as JSON and the cache falls back to `os.tmpdir()` when its folder is read-only.
- `includedFiles: ["../../cache/**"]` ships curated caches. Untested on Netlify: whether
  the cache folder resolves after bundling. If not, set `CACHE_DIR`.
- Without keys a run replays the sample with a paced feed and says so.

## Open

- A String key to verify AI Mode and Places responses (Kuljot holds it).
- `POST /api/simulate` returns 501 until 2a's `simulate()` lands; "Try a change" shows that.
- Wiring 2b's `AccuracyReport` and fix tournament into `DashboardData` once PR 3 merges.

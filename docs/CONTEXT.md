# Context dump: Surfaced, for setting up Jayden's workstream (2b)

Written 2026-12-12 at the end of a planning and setup session. For a new Claude Code
session whose job is to set up workstream 2b (fixes and accuracy) for Jayden.

- **Live planning doc (source of truth):** https://claude.ai/artifact/89rod9TW5W4oEm9XMfGfBL
  (`docs/planning.md` in this repo is a dated snapshot of it)
- **Repo:** https://github.com/clarkejayden/surfaced (private, branch `main`)
- Treat anything marked **OPEN** as undecided: ask the user, don't choose.

---

## 1. The project in one paragraph

Surfaced shows a local business owner (restaurant or bar) what Google AI Mode and
ChatGPT say about them, finds why competitors get recommended instead and which facts
the AI gets wrong, generates fixes, and **tests those fixes in a simulator** instead of
waiting weeks for reindexing. The owner gets an interactive dashboard and can test their
own changes too. 36-hour hackathon at **Bilt NYC, 837 Washington Street (Meatpacking
District)**.

## 2. Team and owners

| Workstream | Owner | Owns |
| --- | --- | --- |
| 1. Pipeline and audit | Kian (team captain, sick, working **async**) | Engine calls (AI Mode through String; ChatGPT through String or OpenAI web search), String scraping and paragraph tracing, parser and name matching, fast mode |
| 2a. Simulator engine | Kuljot | Snapshots (String search and fetch, stealth browser for Yelp and Google Business Profile), answer generation with seeded shuffled source order and the median over runs, calibration against the real audit |
| **2b. Fixes and accuracy** | **Jayden** | See section 5 |
| 3. Owner sandbox | Kian: UI/UX | Dashboard, "test your own change" input, fact-sheet confirm screen, live feed |
| Pitch and backup video | Everyone | |

- Kuljot holds the String API key. **No new keys until his credit runs out.** He also
  owns sourcing (or cutting) the market stats in the pitch.
- Kian is the domain expert on simulating changed pages. 12 questions for him are in the
  planning doc ("Simulating a changed page: questions for Kian"); his answers may change
  2a and 2b. Check the doc for answers before designing anything they touch.

## 3. Tracks and what they judge

| Track | Judged on |
| --- | --- |
| **FDE** and **Peri** | Partner with a real local business; the submission names the business and the **role** of the person there. Criteria: real-world need (how clearly it addresses a problem the business faces), **usability** (could the business adopt it immediately), execution (complete and working end to end) |
| **String** | Use of String's stealth browser and API |
| **Netlify** | App deployed on Netlify and using Netlify Server in some capacity |
| **Vert** | UI/UX: intuitive, polished, aesthetic |
| Bilt | **Not entering** (decided 2026-12-12) |

## 4. Settled decisions (2026-12-12)

- **Demo user:** the business owner. **Deploy step:** present fixes for approval; no direct website edits.
- **Rewriter vs fix list:** both. The simulator treats every source (own site, Yelp,
  Google Business Profile, best-of lists) as an editable snapshot; the baseline decides
  which fixes the demo leads with.
- **Headline score:** mention rate (answers naming the business over scored answers, all
  runs, both engines), always with raw counts ("Named in 9 of 60 answers (15.0%)").
  Average rank, share of voice and citation rate sit behind it.
- **Accuracy:** second pillar in the UI, **scored separately** ("6 of 8 facts correct"),
  never mixed into the headline. Capped scope: 8 questions, fact-sheet confirm, error
  labels, paragraph tracing only for wrong answers.
- **Onboarding scope:** restaurants and bars near the venue only.
- **Simulator retrieval:** natural top results per prompt (String search with location),
  always including the business's own page and listings; say so openly in the pitch.
- **Engines:** String for Google AI Mode (with coordinates); SerpApi dropped. ChatGPT
  through String's `/v1/integrations/chatgpt/answer` if it takes a location (untested,
  not in String's public spec), else the OpenAI API's web search with location.
- **Language:** TypeScript by default; some Python allowed for isolated pieces, exchanging
  data through the shared JSON records.
- **Prompt grid:** 50 prompts, 60/40 tuning/held-out split, 10-prompt fast mode.

## 5. Jayden's workstream: 2b, fixes and accuracy

**Goal:** generate fixes, prove which ones help, and catch what the AI gets wrong about
the partner business.

**Owns:**
1. **Rewrite strategies.** 3 to 5 versions of the business's page (and Yelp / Google
   Business Profile text where it helps), one strategy each. Prefer non-manipulative
   strategies: content improvement, authoritative tone, answer-first FAQ, structured data.
   No made-up quotes or statistics (LIVE-GEO flagged every rewrite that added statistics).
2. **Fact-checking rewrites** against the confirmed fact sheet; remove unsupported claims
   before testing.
3. **Held-out lift.** Choose the winning rewrite on the 30 tuning prompts only; report its
   lift on the 20 held-out prompts only.
4. **Diagnosis experiments.** Causal checks through the simulator, e.g. remove a
   competitor's FAQ, or add missing hours to the business's page, and see whether the
   mention rate moves.
5. **Fact sheet.** About 8 facts pre-filled from the website, Google Business Profile and
   Yelp; flag where sources disagree; the owner confirms or corrects.
6. **Accuracy scoring.** Ask the engines the 8 questions, extract a typed value (time,
   phone digits, price range, yes/no), compare with the fact sheet by the rule in
   `prompts/accuracy_questions.json`. Labels: `correct`, `wrong`, `outdated`, `conflated`,
   `missing_or_hedged`. **No LLM judge on whole answers.** `outdated` and `conflated` need
   evidence from paragraph tracing (the older source, or the other business); otherwise
   label `wrong`.

**Done when:** a before/after lift on held-out prompts for the partner business.

**Interface with 2a (Kuljot), to agree by hour 1:**
`simulate(prompts, snapshots, { engine, orders, seed }) -> AnswerRecord[]` (type
`SimulateFn` in `src/shared/types.ts`). Records have the same shape as the real audit,
so the shared scoring script and the dashboard work on both. 2b calls it twice (original
and edited `SnapshotSet`, same seed) and compares with `scoreVisibility()` on held-out
prompts. 2b can start on saved snapshots and connect to 2a around hour 6.

**Usability (FDE/Peri):** every approved fix should be ready to apply today: exact text
for Google Business Profile, Yelp and the website, plus structured data (JSON-LD) to paste.

**Recommended simulator approach** (planning doc, "Ways to do it"): A (replay the real
sources the engines cited, plus the business's own pages) + C (Gemini model for AI Mode,
GPT model for ChatGPT) + D (paired runs: same sources, orders and seeds before and after;
lift = after minus before on held-out prompts, interval by resampling prompts). B (a local
retrieval step) is a stretch. Checks: negative control (footer edit shows no lift),
positive control (being added to a cited best-of list shows a clear lift), calibration
figure, fact-check.

**Blocked on / waiting for:**
- **The partner business is not picked yet** (top to-do in the planning doc): a restaurant
  or bar in the Meatpacking District, plus the person's name and role. The fact sheet
  depends on it.
- Kian's answers to the simulator questions.
- The hand-run baseline (10 prompts typed into ChatGPT and AI Mode) has not been run.

## 6. Repo state (commit 9284370 on `main`)

| Path | What | Status |
| --- | --- | --- |
| `prompts/grid.json`, `prompts/prompts.json` | 5 intents x 5 qualifiers x 2 phrasings, Meatpacking District, coordinates ~40.7406, -74.0080 (approximate, check on a map before freezing), split and fast-mode flags | Draft v0.1, not frozen |
| `prompts/accuracy_questions.json` | 8 fact questions + identity check, each with type and comparison rule | Draft |
| `prompts/RULES.md` | Rules for prompts and accuracy questions | |
| `prompts/build_prompts.py` | Regenerates prompts.json (no deps) | |
| `src/shared/types.ts` | `AnswerRecord`, `Business`, `Snapshot`, `SnapshotSet`, `SimulateFn`, `ProgressEvent`, `AccuracyLabel` | Change only by team agreement |
| `src/scoring/score.ts`, `match.ts` | The one scoring script + alias name matching | Tested; change by agreement |
| `src/simulator/simulate.ts` | `simulate()` stub (2a), `seededShuffle()`, `withEditedSnapshot()` | Helpers tested |
| `src/engines/string.ts` | String fetch, search, AI Mode with location. AI Mode response fields (`aiMode.text`, `aiMode.sources[].url`) come from String's skill, unverified | Kian's |
| `src/engines/chatgpt.ts` | Stub | Kian's |
| `src/cache/cache.ts` | File cache; `CACHE_ONLY=1` makes misses errors | |
| `netlify/server/index.ts` | Netlify Server: `POST /api/runs`, WebSocket `/api/runs/:id/events` (uses `@netlify/server` `upgradeWebSocket`), placeholder run | WebSocket path untested locally |
| `web/` | Placeholder | Kian's |
| `docs/planning.md` | Planning doc snapshot | |

Commands: `npm install`, `npm run typecheck`, `npm test` (node:test via tsx; 6 tests
passing). Node 22. Nothing exists yet for 2b beyond the shared types, helpers and
`accuracy_questions.json`; a natural home is `src/fixes/` and `src/accuracy/`.

## 7. String API notes

- REST base `https://request.usestring.ai/v1`, `Authorization: Bearer $STRING_API_KEY`.
  OpenAPI: https://usestring.ai/openapi.json. Docs: https://docs.usestring.ai
- `POST /fetch {url, format: "markdown", executeJS?}`; `POST /search {query, engine:
  "google" | "google_ai_mode", location?, coordinates?: {latitude, longitude, radius}}`.
  Google results include the local pack (`places`).
- Browser sessions: `POST /sessions` (proxy, countryCode, record) and `GET /wss`.
- Keyless: 50 requests / 100 credits per day per IP, basic fields only.
- String's free AI visibility check overlaps our Audit step; its method is the MIT skill
  `usestring/tools` `skills/string-ai-visibility/SKILL.md`. Pitch line for String's
  judges: their check tells you where you stand; Surfaced tests what would change it.

## 8. Environment and workflow notes (Claude Code cloud sessions)

- `gh` works through repo-scoped REST only: no GraphQL, no `gh repo create`, no
  `gh pr create`. Open PRs with `gh api repos/clarkejayden/surfaced/pulls -f title=...
  -f head=... -f base=main -F draft=true -f body=...`.
- The session's network allowlist includes `usestring.ai`, `www.netlify.com`,
  `docs.netlify.com`; package registries are allowed. Other hosts may be blocked.
- Push work on a branch and open a draft PR; the user has merged PRs on request.

## 9. Rules that must hold

- Never write fake reviews, seed forum posts, buy list placements, or pose as customers.
- Outreach is drafted by the tool and sent by the owner; never send anything real.
- People and bots must see the same page (no cloaking).
- **Secrets:** the Bilt track guide PDF contains a Checkout client secret. Never commit it,
  cache it, or show it. API keys only in env vars (`.env` is git-ignored; see `.env.example`).
- Report predicted visibility, never "real" visibility, from the simulator.

## 10. Still OPEN

- Partner business and contact role (blocks the fact sheet and the demo story).
- Kian's answers on how to simulate changed pages.
- Whether String's ChatGPT endpoint takes a location.
- The exact venue coordinates before freezing the grid at v1.

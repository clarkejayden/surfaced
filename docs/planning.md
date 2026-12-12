<!-- Snapshot of the live planning doc, exported 2026-12-12. The live doc is the source of truth: https://claude.ai/artifact/89rod9TW5W4oEm9XMfGfBL -->

# Bilt Hackathon: decisions, gaps and work split

The Ninety Labs

The product is a sandbox for AI visibility and accuracy aimed at local business owners: audit, diagnose, simulate fixes, present them, then monitor. The simulator is the technical core, and live onboarding of a business we've never seen is the target wow moment.

**Code:** [clarkejayden/surfaced](https://github.com/clarkejayden/surfaced) (private GitHub repo). `docs/planning.md` there is a dated snapshot; this doc stays the source of truth.

## Decisions so far

Seventeen design and scope questions are settled as of 2026-12-12; the hand-run baseline now only sets the calibration figure and which fixes the demo leads with.

| Question | Where it landed |
| --- | --- |
| Who the demo is for | The business owner, not Bilt or its members |
| Main tracks | Peri, FDE, String, Netlify and Vert. Vert is judged on UI/UX: the product should be intuitive, polished and aesthetic. String judges use of its stealth browser and API; Netlify asks for the app deployed on Netlify and using Netlify Server in some capacity. A Bilt member problem is not the main focus |
| Technical core | The simulator: test original vs changed pages without waiting for reindexing |
| What the owner gets | An interactive dashboard, including access to the simulator to test their own changes |
| How visibility is shown | A headline score, the metrics behind it, and one sentence explaining it |
| Moment judges remember | The before-and-after score, ideally inside a live onboarding of a business we've never seen |
| Deploy step | Present fixes to the owner; direct implementation only later, once trusted |
| Rewriter vs fix list as the core | Both: the simulator treats every source (own site, Yelp, Google Business Profile, best-of lists) as an editable snapshot; the baseline decides which fixes the demo leads with |
| Accuracy's weight | Second pillar in the UI with capped scope: 8 questions, fact-sheet confirm, error labels, tracing only for wrong answers |
| Headline score | Mention rate across all runs and both engines, always with raw counts; rank, share of voice and citation rate sit behind it. Accuracy is scored separately ("6 of 8 facts correct") |
| Venue and area | Bilt NYC, 837 Washington Street. The prompt grid targets the Meatpacking District, not Columbia |
| Live onboarding scope | Restaurants and bars near the venue only; other categories are roadmap |
| FDE and Peri | Partner with a real local business. The submission names the business and the role of the person there. Judged on real-world need, usability (could they adopt it immediately) and end-to-end execution |
| Simulator retrieval | Natural top results per prompt (String search with location), always including the business's own page and listings; stated openly in the pitch |
| Engines | String for Google AI Mode with location; SerpApi dropped. ChatGPT through String if its endpoint takes a location, otherwise OpenAI web search |
| Language | TypeScript by default; some Python allowed for isolated pieces, exchanging data through the shared JSON answer record |
| Prompt grid | 50 prompts (5 intents, 5 qualifiers, 2 phrasings), 60/40 tuning and held-out split, 10-prompt fast mode |

## Product flow

The five steps stay, with the simulator doing the heavy lifting in the middle.

1. **Audit.** Run a grid of customer prompts (intent × qualifier × phrasing) on Google AI Mode and ChatGPT. Report the share of answers naming the business, which prompt variations help or hurt, and where it never appears. String fetches each cited page so every claim can be traced to the exact paragraph it came from.
2. **Diagnose.** Explain why competitors appear instead. Use the simulator here too: remove a competitor's FAQ or add missing hours and see whether the mention rate moves, giving causal evidence rather than guesses.
3. **Simulate.** Generate several fixes and test each against the original page in the simulator, keeping prompts, competitors and model fixed. Report predicted visibility, not real visibility.
4. **Deploy.** Present the strongest fixes to the owner to approve. No direct website access during the hackathon.
5. **Monitor.** Re-run the audit after reindexing and compare real results with the simulator's prediction. For the pitch, not the build.

## Selling point and demo

The pitch in one line: a feedback loop for AI visibility that doesn't exist today, so owners test changes in minutes instead of waiting weeks for reindexing.

- **The product:** the simulator as a sandbox the owner uses, not just a back-end check. They get proposed fixes and can also test their own changes.
- **The technical depth:** why the simulator can be trusted. Calibration against real engines, held-out prompts, shuffled source order, repeated runs and reported spread.
- **The plumbing:** String (scraping, search and Google AI Mode) and the parsers. One sentence in the pitch, more for the String track.

**Live onboarding as the wow.** Onboard a business the tool has never seen, on stage, to show the pipeline is plug and play. The before-and-after score becomes the payoff at the end of that run. What it needs:

- A **fast mode** that finishes in about 2 to 3 minutes (for example 10 prompts, 1 engine, 3 rewrites).
- A progress feed on screen while it runs ("scraping site… 7 sources found… ChatGPT named 4 competitors…").
- A rehearsal on 10 to 15 unseen businesses, recording the success rate, plus a pre-onboarded fallback.

## Accuracy as a second pillar

Visibility gets a business found; accuracy stops it losing the customer once it is found. Accuracy may also be the easier half to build.

- **Clear ground truth.** The business closes at 10pm or it doesn't, so scoring needs no calibration.
- **Measurable live.** Ask the engine about hours, prices and location and compare with the truth. No indexing wait.
- **Simple to simulate.** Correct the source snapshots, ask the same questions again, measure.
- **Easier to defend.** It makes AI more correct rather than gaming it.

Each wrong fact gets a label: **wrong**, **outdated**, **conflated** (taken from another business or location) or **missing/hedged**. Combined with String's paragraph tracing, the owner sees exactly which page caused the error.

Owner input stays light: pre-fill facts from the website, Google Business Profile and Yelp, highlight where those sources disagree, and have the owner confirm about 8 facts. That also fits live onboarding.

## String's AI visibility check: overlap and differences

String already runs a free [AI visibility check](https://usestring.ai/tools/ai-visibility) that covers most of our Audit step, but nothing like the simulator. Its method is published as an MIT-licensed [agent skill](https://github.com/usestring/tools/blob/main/skills/string-ai-visibility/SKILL.md), first published 2026-12-09.

**How it works.** It takes one domain, reads the homepage and searches for alternatives and community reviews, then writes 12 questions: 11 that never name the company and 1 that checks accuracy. It asks each question once on ChatGPT, Google AI Overviews, optionally AI Mode, and Claude, Perplexity and Gemini when keys are set. It reports visibility, mention and citation rates, a ranked list of every company named, results by assistant and by intent, questions won and lost, and pages cited when the company was left out. It ends with up to 6 ranked fixes: write a page, get listed, community, fix accuracy, strengthen a page.

| Area | String's check | Surfaced |
| --- | --- | --- |
| Fixes | Advice only, untested | Rewrites generated, fact-checked, and tested in the simulator for a predicted lift |
| Runs per question | One run on one date | Several runs per prompt, median and spread reported |
| Market | Software vendors (buyers, "alternatives to X"), no location | Local businesses, neighbourhood location on every call, prompt grid by intent, qualifier and phrasing |
| Accuracy | One question, checked against the homepage | Fact sheet from website, Google Business Profile and Yelp, owner confirms about 8 facts, four error labels |
| Sources | Cited URLs | Paragraph tracing to the exact source line |
| Diagnosis | Lists pages cited on lost answers | Causal checks in the simulator (remove a competitor's FAQ, add missing hours) |

Pitch line for String's judges: String's visibility check tells you where you stand; Surfaced tests what would change it before you publish. Build on their check and credit it openly rather than compete with it.

**What it changes in the build**

- **String may replace SerpApi.** Its [search API](https://usestring.ai/openapi.json) has `engine: "google_ai_mode"` with `location` and `coordinates`, so every query can sit in the venue's neighbourhood, and it returns Google's local pack (`places`). The skill also calls a ChatGPT endpoint (`/v1/integrations/chatgpt/answer`) that is not in the public API spec; test it, and whether it takes a location, before relying on it. Keep OpenAI web search as the fallback.
- **One String key** covers fetch, search, both engines and the stealth browser. Sign up with .edu emails for $20 of credit each; check per-call cost on the [pricing page](https://usestring.ai/pricing.md).
- **String's track rewards its agentic stealth browser** ([track page](https://usestring.ai/eeg-hackathon)), not plain fetches. Use it for Yelp and Google Business Profile pages and for simulator snapshots.
- **Scoring script candidate.** Their denominator rules, company roll-up and URL canonicalisation could seed our hour-1 scoring script and make our audit numbers comparable with theirs. Team decision; the headline formula is still open.

Not yet checked: the web tool's actual output and the ChatGPT endpoint's documentation. Both need a String API key.

## Gaps and open questions

The biggest gap is that nobody has run the baseline yet; ten prompts typed by hand would answer several of the questions below.

**Decide before the event**

- [ ] **Pick the partner business** near the venue (restaurant or bar in the Meatpacking District) and the person there, with their role. FDE and Peri require both, and the baseline candidates should come from the same area.
- [ ] **Run 10 prompts by hand** on ChatGPT and AI Mode for candidate restaurants. If they appear in roughly 15% or more of answers, calibration means something; near 0% means getting found matters more than page wording.
- [x] **Rewriter or fix list as the core.** Do engines cite the business's own site, or Google Business Profile, Yelp and listicles? The baseline's source map decides.
- [x] **Accuracy's weight:** equal pillar with its own owner, or folded into the audit.
- [x] **Live onboarding scope:** any business, or any business within the calibrated category (e.g. restaurants and bars nearby)? Generalising and calibration pull against each other.
- [x] **Peri and FDE briefs:** known; see the decisions table.
- [x] **Bilt track:** decided on 2026-12-12: we are not entering the Bilt track.

**Simulator design**

- [x] Retrieve the business's page naturally, or force it into the context? Be consistent and state it.
- [x] Hold back prompts so the winning rewrite is scored on prompts it wasn't picked on.
- [x] Whether the simulator also tests fixes to outside sources (edited Yelp or Google Business Profile snapshots).
- [x] The headline score's formula, fixed before any results come in.

**Practical checks**

- [x] SerpApi quota: no longer needed, String replaces it.
- [ ] Business-name matching in the parser (aliases like "Da Capo" vs "Da Capo Ristorante").
- [ ] Sources for the market stats in the pitch, or cut them (Kuljot). Also Kuljot: the String API key; no new keys until his credit runs out.
- [ ] Keep the Bilt Checkout client secret out of the repo, cached results and screenshots.

## Prospective work split

Three people across four workstreams, built around live onboarding; Kian works asynchronously.

| Workstream | Owner | Owns | Done when |
| --- | --- | --- | --- |
| 1. Pipeline and audit | Kian (working async) | Engine calls (Google AI Mode through String; ChatGPT through String or OpenAI web search), String scraping and paragraph tracing, parser and name matching, fast mode. The prompt grid and shared scoring script are already drafted in the repo; change them only by team agreement | Any unseen nearby business runs end to end in about 3 minutes; success rate measured on 10 to 15 rehearsal businesses |
| 2a. Simulator engine | Kuljot | Snapshots (String search and fetch, stealth browser for Yelp and Google Business Profile), frozen and editable; answer generation with shuffled source order and the median over runs; calibration against the real audit | Calibration figure recorded |
| 2b. Fixes and accuracy | Jayden | 3 to 5 rewrite strategies, fact-checking rewrites against the fact sheet, held-out lift, diagnosis experiments (e.g. remove a competitor's FAQ), the fact sheet and the 8 accuracy questions | Before-and-after lift on held-out prompts for the partner business |
| 3. Owner sandbox, accuracy and pitch | Kian: UI/UX. Pitch and backup video: everyone | Dashboard (score, metrics, sentence, competitors, fixes), "test your own change" input, fact sheet confirm screen, pitch and backup video | The dashboard tells the full story for one business from cached data, and the live run streams into it |

2a and 2b meet at one interface, agreed by hour 1: simulate(prompts, snapshots) returns answer records in the same shape as the real audit, so the scoring script and the dashboard work on both. 2b can start on saved snapshots and connect to 2a around hour 6.

**Shared checkpoints** (from the original plan): shared answer format and scoring script by hour 1; one real result end to end per workstream by hour 6; feature freeze at hour 24; backup demo recorded by hour 34.

**Candidates to cut or make stretch goals:** press pitches, review-request tags, outreach drafts for cited lists, Perplexity as a third engine, and the live answers page that needs the owner to change DNS. Live onboarding now does the wow job that page was meant to do.

## Simulating a changed page: questions for Kian

Kian knows this area best, so these ask how he planned to predict what AI says after a change, before 2a and 2b lock their interface. Answers can go inline or as comments.

**What gets changed and where**

1. When you pictured "the website after the changes", was that only the business's own site, or also its Yelp and Google Business Profile listings?
2. How is a change applied: editing the frozen text snapshot, or rebuilding the page and fetching it again?

**What the simulated AI reads**

3. For each prompt, which pages go into the context: the URLs the real engines cited in the audit, a fresh search, or a fixed pool? How many competitors?
4. We decided to always include the business's own page and listings. Does that match your plan, and how should we word that limit in the pitch?

**How the answer is generated**

5. Which model writes the simulated answer, and with what prompt? One generator for both engines, or one per engine (e.g. a Gemini model for AI Mode, a GPT model for ChatGPT)?
6. How many shuffled source orders per prompt, and do the before and after runs reuse the same orders and seeds?

**Telling a real lift from noise**

7. How do we decide a lift is real rather than run-to-run variation: an interval, a test across prompts, a minimum effect?
8. How do we show the simulator matches reality: which agreement figure against the real audit, and what if the partner business is almost never named (floor effect)?
9. How do we stop rewrites from gaming our own generator (keyword stuffing) instead of helping with real engines?

**Practical**

10. How many model calls does one before/after comparison take, and does that fit fast mode's 2 to 3 minutes?
11. For "test your own change", what does the owner edit, and which snapshot does it change?
12. Did you have papers or code in mind (GEO-bench, LIVE-GEO, AgenticGEO) that we can reuse?

### Ways to do it

The recommended setup combines A, C and D, with B as a stretch; Kian's answers above may change it.

| Approach | How it works | Strength | Limit |
| --- | --- | --- | --- |
| A. Replay the real sources | For each prompt, freeze the pages the real engines cited in the audit plus the business's own page and listings. An LLM writes a cited answer from them; the scoring script parses it. Swap in the changed page and run again. | Same setup as the GEO paper; cheap; uses data the audit already collects | Shows whether AI recommends the business once it reads the page, not whether AI finds it |
| B. Add a retrieval step | Build a pool per prompt (top 20 search results, listings, the business's pages) and let a local ranker (keyword or embedding search) pick the top pages before the LLM answers | A rewrite that adds "open late" can now get the page picked for more prompts, which partly models being found | Our ranker is not Google's or Bing's; adds build time |
| C. Match the model family | Use a Gemini model as the generator for AI Mode and a GPT model for ChatGPT, each with a prompt that copies that engine's answer style | Smaller gap between simulated and real answers, which helps calibration | Two generators to tune |
| D. Paired runs | Before and after use the same sources, the same 10 shuffled orders and the same seeds; only the changed page differs. Lift = after minus before on held-out prompts, with an interval from resampling prompts | Removes most run-to-run noise, so small lifts become visible; easy to explain | More calls per comparison (fast mode may need 3 orders, not 10) |

**Checks that prove the simulator works** (useful for the pitch too):

- **Negative control:** a change that should do nothing (e.g. editing the footer) must show no lift.
- **Positive control:** a change that must help (e.g. adding the business to a cited best-of list) must show a clear lift.
- **Calibration:** the simulated baseline should name roughly the same businesses as the real audit; record the agreement figure, counting competitors too to avoid the floor effect.
- **Fact-check:** every rewrite is checked against the confirmed fact sheet before it is tested, so no lift comes from invented claims.

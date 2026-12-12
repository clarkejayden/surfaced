# joinquad.ai events-page test: pre-registered prediction

Written 2026-12-12, before deploy. Page: https://joinquad.ai/columbia/events-this-week
Canary: "Chef Mike's Swipe Drive" (Columbia Housing Equity Project, Mon–Wed Dec 14–16, 12–3pm).
"Last Globalist Standing?" was dropped on 2026-12-12: AllEvents already lists it, and the simulator's
"before" arm (no Quad page) mentioned it in 4 of 4 runs.
Baseline (AI Mode, 2026-12-11, 5 prompts): Quad named 1/5 (via Spectator), joinquad.ai cited 0/5.

## Find step (judgement, not simulated)

| Engine | Prediction within 72 h of deploy + recrawl requests |
| --- | --- |
| ChatGPT search | OAI-SearchBot or ChatGPT-User fetches the page (crawl_log). Canary probes answered from the page in at least 1 of 2. Broad prompts: Quad cited in at most 1 of 3. |
| Google AI Mode | Googlebot fetches the page after "Request indexing". Canary probes: page found for at least 1 of 2 once indexed (it is the only source). Broad prompts ("events this weekend" etc.): Quad still cited in 0 of 3: official columbia.edu calendars outrank a new page on a low-authority domain. |

Wrong in the interesting direction if: AI Mode cites the page for a broad prompt within 72 h.

## Answer step (simulated, predict_quad.py)

Recorded in prediction.json at 2026-12-12T00:36:42, gemini-3.8-flash, 4 shuffled orders,
grounding off, pool = Google Search-grounded sources (3–6 per prompt) ± the Quad page.

| Prompt | Quad page cited (before → after) | "Quad" named by brand (before → after) |
| --- | --- | --- |
| events at Columbia University this weekend | 0/4 → 4/4 | 0/4 → 0/4 |
| Columbia University club events this week | 0/4 → 4/4 | 0/4 → 0/4 |
| free things to do at Columbia University tonight for students | 0/4 → 4/4 | 0/4 → 0/4 |

Prediction, if the engine reads the page: it becomes the main cited source for all three broad
prompts, and the answer lists Quad's events, but the answer does not say "Quad". The citation chip
carries the brand, the text doesn't.

Canary probes, recorded in prediction_canary.json at 2026-12-12T00:48:14. Scored on facts only the
page has (Dec 14–16, 12–3pm), because the second prompt names the event itself:

| Prompt | Gives the page-only dates/times (before → after) | Quad page cited (after) |
| --- | --- | --- |
| Is there a meal swipe drive at Columbia this week? | 0/4 → 4/4 | 4/4 |
| What is Chef Mike's Swipe Drive at Columbia? | 0/4 → 4/4 | 4/4 |

Without the page, the model knows only HEP's generic Saturday swipe drive at the Sundial (from
columbiahep.wordpress.com) or says it has no information. So after deploy, a real answer that gives
"Dec 14–16" or "12–3pm" for this event can only have come from the Quad page.

## Deploy log

| Time (ET) | Event |
| --- | --- |
| 2026-12-12 00:36 / 00:48 | Predictions recorded (prediction.json, prediction_canary.json) |
| 2026-12-12 00:58:45 | Page live on joinquad.ai, SHA e49a8dd5; checks passed; canary on page Dec 14–16 |
| 2026-12-12 00:59:32 | IndexNow ping accepted (HTTP 202) |
| 2026-12-12 01:43:44 | Homepage "this week at columbia" block live (SHA dd6532c0), server-rendered, canary pinned; verified as Googlebot |
| 2026-12-12 01:44:02 | IndexNow accepted for / and /columbia/events-this-week |
| pending | Search Console "Request indexing" for / and the events page, Bing URL submission (Kian) |

Note: the canary is now on two URLs (homepage and events page). Both are Quad pages, so a quote of
the canary dates still proves an engine read Quad; crawl_log shows which URL was fetched.

| 2026-12-12 02:36:35 | crawl_log watches / too (SHA 3155c9d6): all bots, plus humans arriving from search or an AI engine, or with a utm |

| 2026-12-12 02:55:32 | All schools with events get a page (SHA 57e5592e); homepage "this week on campus" rows; crawl_log names Google-InspectionTool, Storebot-Google, AdsBot-Google |
| 2026-12-12 14:58:57 | Site name "quad": WebSite JSON-LD on /, og:site_name on every page, /e footer no longer says join-quad.com (SHA b4d1f97e); IndexNow for / at 14:59:16. Week page titles/copy unchanged. Verified as Googlebot |
| 2026-12-12 14:45:22 | School logomarks on homepage rows, count line removed (SHA 136bc06d); IndexNow HTTP 200 for / + 9 school pages |

crawl_log: exclude id ≤ 5, 35, 45–55 and 241–242 (deploy checks).

## Observed crawls

| Time (ET) | Agent | Path | Note |
| --- | --- | --- | --- |
| 12-12 01:44:22 | Bingbot | /columbia/events-this-week | 20 s after the IndexNow ping (Bing feeds ChatGPT search) |
| 12-12 02:06:44 | PerplexityBot | /robots.txt | |
| 12-12 02:39–02:40 | Google-InspectionTool | / and events page | Kian's Search Console live tests (logged as non-bot until the bot-detection fix) |
| 12-12 02:40:50 | **Googlebot** | **/** | First Googlebot fetch of the homepage with the block + canary, after Request indexing |
| 12-12 02:42:50 | **Googlebot** | **/columbia/events-this-week** | First Googlebot fetch of the events page, about 1 h 44 min after deploy |

| 12-12 02:57–12:27 | Claude-SearchBot | /, all 9 school pages | Anthropic's search index, unprompted |
| 12-12 03:33–14:27 | OAI-SearchBot | /robots.txt only (5×) | ChatGPT's indexer checked permissions but has not fetched a page yet |
| 12-12 03:52–14:46 | Googlebot | / (3×), /columbia (2×) | Repeat fetches |
| 12-12 14:45:55 | Bingbot | all school pages + / | Seconds after the second IndexNow ping |
| 12-12 14:46:11 | **Googlebot** | **all 9 school pages** (+ 3 that 404) | First Google fetch of the new schools |
| 12-12 11:21:30 | **human, referrer www.google.com** | **/columbia/events-this-week** | First click from Google to the page. Could be Kian or the team: check before counting it |

Noise to ignore: ShapBot, AhrefsBot, AwarioBot, YandexBot, and an "iPhone OS 13" UA that follows the homepage's src-tagged links (a crawler, not a person). Bots following those links means src counts need is_bot = false.

Fetched is not the same as indexed or used in AI answers. Next signals: Search Console shows "URL is on Google" for the events page, then an AI answer quotes the canary dates.

## Result 1: AI Mode, about 14 h after deploy (2026-12-12, ~15:30 ET)

Built-in browser, signed out, udm=50, one run per prompt, searcher in New York. Cross-checked with the
page session's own run at 14:45–14:55 ET (its notes file ai-mode-post-test-2026-12-12.md has a screenshot).

| Prompt | Prediction | Real | Verdict |
| --- | --- | --- | --- |
| What is Chef Mike's Swipe Drive at Columbia? | page-only date given, Quad cited | "Another … is scheduled for Tuesday, December 15, 2026", citing joinquad.ai ("Chef Mike's Swipe Drive - join-quad.com") | **Hit.** Dec 15 appears in no other source shown |
| Is there a meal swipe drive at Columbia this week? | page-only date given | Answers from HEP's Instagram (Chef Mike's drive Thu/Fri/Sun, Dec 13); no Dec 14–16, Quad not cited | Miss |
| 5 broad prompts (baseline set) | AI Mode cites Quad 0/3 broad | Quad named or cited 0/5 (baseline was 1/5, via the Spectator, which is gone this run) | As predicted |

What this shows:
- **The find step works for a narrow query.** Google indexed and used a Quad page within about 14 h of
  deploy. But it used the per-event page (/e/<id>), not the week page, so the week page was not needed
  for this win. The answer gives one date of three (Dec 15), which suggests the event page shows only
  one occurrence: check that.
- **The canary was less clean than we thought.** HEP has posted a Chef Mike's swipe drive on Instagram
  (Dec 13), which neither our grounded pool nor the HEP website check saw. The event name is not
  Quad-only. The date Dec 15 still is, so score on the date only.
- **The answer step matched the simulator's prediction**: page cited, brand not named in the text.
  The only brand mention is the citation chip, and it reads "join-quad.com" (site-name fix sent).
- **Broad prompts are unchanged**, as predicted: official calendars still win them.
- ChatGPT: not run (needs Kian's account). OAI-SearchBot has fetched robots.txt only, so expect no
  ChatGPT effect yet.

Follow-up, 15:10 ET: Quad's Dec 14–16 dates are correct. They come from HEP's Instagram post of Dec 10,
whose flyer says Mon Dec 14, Tue 15, Wed 16, 12–3pm. The Thu/Fri/Sun drive AI Mode cited is a different
HEP post that Quad never ingested. Event pages now list every date of a multi-date event, carry an
organizer byline and Event JSON-LD with sameAs, and club pages are server-rendered (SHA ec5c304d).

## Other schools (added 2026-12-12, after deploy)

Same design as Columbia, one test per school. No canary on these pages, so the evidence is a Quad
citation for the school's prompt. Before = AI Mode now, while Google has fetched but probably not
indexed the page (Googlebot first fetched all of them at 14:46 ET). Prediction, by judgement: Quad
cited within 72 h for the small schools (1 event, few competing sources) more often than for NYU or
Johns Hopkins, whose official calendars dominate. These pages are thin (1 event), so "cited" there is
weak evidence of value to a student.

| School | Page events (Dec 12–18) | Prompt | Before (AI Mode) | 24 h | 72 h |
| --- | --- | --- | --- | --- | --- |
| NYU | 26 | NYU club events this week | not cited; points to NYU Engage (login) + public calendars | | |
| Johns Hopkins | 18 | Johns Hopkins club events this week | not cited; Hopkins Groups + alumni events | | |
| Northeastern | 14 | Northeastern club events this week | not cited; "events lighter, finals"; campus calendar | | |
| Cornell | 6 | Cornell club events this week | not cited; answers about the Cornell Club of New York | | |
| Vanderbilt | 1 | Vanderbilt club events this week | not cited; answers about Vanderbilt alumni in NYC | | |
| Notre Dame | 1 | Notre Dame club events this week | not cited; answers about the Notre Dame Club of NYC | | |
| Rice | 1 | Rice club events this week | not cited; "clubs paused for finals" | | |
| Brown | 1 | Brown club events this week | not cited; finals period, a few concerts + alumni events | | |

Before captured 2026-12-12 ~15:00 ET, built-in browser, logged out, udm=50, one run each; Quad named
0/8, joinquad.ai cited 0/8. The searcher is located in New York, so Cornell, Vanderbilt and Notre Dame
answers drift to those schools' NYC alumni clubs: re-run at the same place for a fair after.

Index check, same time: `site:joinquad.ai` lists the homepage and older single-event pages, but no
events-this-week page in the top 10. Google labels the site "join-quad.com" in results (site-name
signal, likely og:site_name or WebSite schema): worth fixing so the chip says "quad".

Penn, UChicago and MIT return 404 + noindex this week (no events), and appear when they have some.

## How to read the real results

- Real engine quotes the canary dates → it read the page (find step passed). Compare with the
  answer-step prediction above.
- Real engine never quotes them by Dec 16 → the find step failed in the window, as predicted for
  the broad prompts on AI Mode.
- Check after deploy at about 6 h, 24 h and 72 h, on AI Mode, AI Overviews and ChatGPT.

# Context dump: Surfaced at the Bilt Hackathon (December 2026)

Written 2026-12-15, after the event, from the repo, its pull requests, and what the team
said in chat. Use it to bring a new session or person up to speed. The planning-time
dump for workstream 2b is [CONTEXT.md](CONTEXT.md); the plan itself is
[planning.md](planning.md).

---

## 1. The event and the result

| | |
| --- | --- |
| Event | **Bilt Hackathon**, 36 hours, at Bilt NYC, 837 Washington Street (Meatpacking District). The team sometimes calls it "the EEG hackathon": String's track page is `usestring.ai/eeg-hackathon`. |
| Deadline | 08:00 ET, Sunday 2026-12-13 |
| Team | The Ninety Labs, 3 people (see section 4) |
| Tracks entered | FDE, Peri, String, Netlify, Vert (5). Bilt's own track was deliberately skipped. |
| Result | **Finalist in all 5 tracks entered. Won the Netlify track ($500).** |
| Traction | The team reached out to 5 local businesses that used the product; all 5 said they liked the changes the agent suggested (team's report, not recorded in the repo). |
| Live app | `surfaced-5byo.netlify.app` |
| Repo | `clarkejayden/surfaced` (private) |

## 2. The problem: GEO for small businesses

Customers increasingly ask AI instead of searching: "best date-night spot in the
Meatpacking District", "cheap lunch near Chelsea Market", "where can I take a group
of 8 tonight?". Google AI Mode and ChatGPT answer with a short list of names. A
business that isn't on that list doesn't get a click, a visit or a second chance.
Optimising for those answers is **generative engine optimisation (GEO)**.

Small, local businesses are worst placed to deal with it:

- **They can't see it.** An owner has no way to know what AI says about them, for
  which questions, or how often they're named. Answers vary run to run, by engine and
  by location, so checking once by hand tells them almost nothing.
- **They don't know why.** When a competitor gets recommended instead, the reason sits
  in the pages AI read: the competitor's FAQ, a best-of list, a Yelp page, a Reddit
  thread. Nobody traces an answer back to its sources for them.
- **AI gets their facts wrong.** Opening hours, phone numbers, prices, whether they
  take reservations, even whether they are the same business as a similarly named one.
  A wrong fact turns a recommendation into a lost customer.
- **They can't tell if a fix works.** Search engines and AI take weeks to reindex a
  change, and real answers are noisy. An owner who edits their website has no
  feedback loop: they wait, check once, and can't tell improvement from chance.
- **The tools aren't built for them.** Existing AI-visibility tools target software
  companies with marketing teams and national keywords ("alternatives to X"), not a
  restaurant that needs neighbourhood-level questions and changes it can make today.
  And the shortcuts on offer (fake reviews, seeded forum posts, bought list
  placements) are dishonest and risky.

**The pitch in one line:** a feedback loop for AI visibility that doesn't exist today,
so owners test changes in minutes instead of waiting weeks for reindexing. For
String's judges: String's visibility check tells you where you stand; Surfaced tests
what would change it before you publish.

## 3. The product: Surfaced

Surfaced is an AI-visibility and accuracy sandbox for local businesses. An owner types
their business name; Surfaced does the rest and explains it in plain language.

1. **Check (audit).** An agent identifies the business, researches it, sets its area,
   and writes the questions its customers would actually ask, covering different
   intents (date night, cheap eats, groups, quick lunch, drinks) and phrasings. It asks
   Google AI Mode and ChatGPT each question from the business's location, several
   times, and scores how often the business is named. The scan plays out live on
   screen, with a map of the rivals AI recommends instead.
2. **Diagnose.** Every claim is traced to the exact paragraph on the page it came
   from, so the owner sees *why* a rival wins and where a wrong fact originated.
   Surfaced lists the third-party pages AI already reads for those questions (forums,
   Q&A sites, directories, best-of lists) and flags the ones that name rivals but not
   the owner.
3. **Get the facts right.** A fact sheet pre-filled from the website, Google Business
   Profile and Yelp, with disagreements flagged, that the owner confirms. AI's answers
   to fact questions are then scored as correct, wrong, outdated, conflated with
   another business, or not stated.
4. **Simulate fixes.** Surfaced drafts honest changes (clearer content, an answer-first
   FAQ, structured data) and fact-checks them against the confirmed facts. It tests
   each one in a simulator that freezes the pages AI read and swaps in the edited
   page, so an owner sees a predicted effect in minutes, judged on held-out questions
   and against a do-nothing control. Owners can also test changes of their own.
5. **Apply.** Paste-ready text for the website, Google Business Profile and Yelp, and
   schema.org markup built only from approved facts. An Apply agent can open a pull
   request on the owner's site repo, publish through a one-line snippet for Wix,
   Squarespace or WordPress, or guide them step by step. Nothing goes live without the
   owner's approval, and Surfaced never logs in to their accounts.
6. **Monitor.** Weekly re-checks on the real engines, with alerts that say which
   engine dropped or started naming the business and who it picks instead. Each
   change is labelled "likely real" or "normal variation", so owners aren't fooled by
   noise. When a fix didn't help, an agent explains what was in the owner's hands and
   what wasn't.

**Principles built in:** owner first and plain language; honest numbers (headline
mention rate always with raw counts, simulator results always labelled as
predictions); no manipulation (no fake reviews, undisclosed posts, bought placements
or cloaking); works for any local business, not just the partner.

**Business model:** **Discover** (free check and report) and **Ascend** (paid via Whop
checkout; needed to publish fixes and for ongoing monitoring).

## 4. Team and who owned what

| Person | GitHub | Workstream | Owned |
| --- | --- | --- | --- |
| Kian Lakhani | `KLKH7` | 1. Pipeline & audit; 3. Owner UI | Team captain (worked async). Engine calls (String for Google AI Mode, OpenAI web search for ChatGPT), scraping and paragraph tracing, name matching, fast/full modes, onboarding, the React dashboard and scan screen, maps, monitoring and alerts, re-checks, Apply (snippet and one-click publish), "why didn't it improve" agent, Whop billing, Netlify Server deploy, demo recorder. ~60 PRs. |
| Kuljot Singh | `kuljot-singh` | 2a. Simulator | Frozen-source simulator, paired before/after generation, calibration against real audits, fresh validation studies, ordinary-search simulator, provider choice (Claude Haiku for AI Mode, GPT for ChatGPT). Held the String credential. 16 PRs. |
| Jayden Clarke | `clarkejayden` | 2b. Fixes & accuracy | Fact sheet and accuracy scoring, rewrite strategies, fact-checker, JSON-LD, lift harness with negative controls, Quad lift test and publishable FAQ, "where to get mentioned", rival coverage, real-AI variance, re-check noise verdict, engine-specific alerts. Repo owner; merged most PRs. Worked through Claude Code. 38 PRs. |

Most commits labelled "Claude" came from team members' Claude Code sessions; the PR
author shows whose session it was.

## 5. Tracks and how the build answered them

| Track | Judged on | What we showed |
| --- | --- | --- |
| FDE, Peri | A real local business partner (named, with the person's role); real need, usability, end-to-end execution | Quad as partner (founder signed off on the FAQ facts); Pastis and other Meatpacking venues audited live; paste-ready fixes and an Apply agent |
| String | Use of String's stealth browser and API | All Google AI Mode audits with location, page fetches for paragraph tracing, ordinary search for the simulator |
| Netlify (**won**) | Deployed on Netlify, using Netlify Server | App on Netlify; Netlify Server API with a WebSocket progress feed for live runs |
| Vert | UI/UX | React dashboard, staged scan, competitor map, report pages, logo reveal, polish passes |

## 6. Architecture

- **Language:** TypeScript (Node 22) everywhere; Python only for isolated analysis
  scripts. Data moves between pieces as shared JSON records (`src/shared/types.ts`).
- `src/engines/`: String client (fetch, search, Google AI Mode with coordinates,
  places), ChatGPT through OpenAI web search, Google Places; cached `askEngine()`.
- `src/pipeline/`: onboarding, roster and name discovery, audit, paragraph tracing,
  dashboard builder, live runs, re-check and noise verdict, monitoring.
- `src/scoring/`: the one scoring script and alias name matching.
- `src/simulator/`: 2a's `simulate()`, frozen snapshot sets, `withEditedSnapshot()`.
- `src/accuracy/`, `src/fixes/`, `src/eval/`: 2b's fact sheet, accuracy labels,
  rewrites, fact-check, JSON-LD, lift, mentions list, variance and evaluation scripts.
- `src/apply/`: the Apply agent (asks where the site lives, opens a PR on the owner's
  GitHub, or hands over to snippet or guided mode; never logs in to owner accounts).
- `src/billing/`: Whop checkout. `netlify/server/`: run API and WebSocket feed.
  `web/`: React dashboard. `src/cache/`: file cache; `CACHE_ONLY=1` replays offline.
- **Headline metric:** mention rate = answers naming the business ÷ scored answers,
  all runs, both engines, always shown with raw counts. Accuracy is scored
  separately ("N of 8 facts correct") with typed rules, never an LLM judge.

## 7. Businesses we worked with

| Business | What | Where the data is |
| --- | --- | --- |
| **Quad** (joinquad.ai) | Partner: campus events and clubs site, co-founded by Kian. Full audit, lift test, publishable FAQ, founder sign-off, mentions list, variance | `eval/businesses/quad`, `cache/exports/quad`, `cache/dashboards/quad.json`, `experiments/quad-*` |
| **Pastis** | Meatpacking restaurant; first real audit, simulator calibration and validation | `eval/businesses/pastis`, `cache/exports/pastis`, `cache/real/pastis-*` |
| Beat The Bomb Brooklyn | Experiences profile; real-AI variance over two days | `cache/exports/beat_the_bomb_brooklyn` |
| Santina, The Standard Grill | Further live audits | `cache/exports/` |

After the event the team discussed switching partner away from Quad; Quad stayed the
partner, and everything is meant to work for any local business.

## 8. Timeline (ET)

- **Thu 12-11 night:** planning artifact exported to `docs/planning.md`; context dump for 2b.
- **Fri 12-12 early:** 2a simulator plan and first implementation; 2b skeleton on a demo
  business; GPT-6.1 Terra chosen for ChatGPT audit and simulation.
- **Fri 12-12 afternoon–evening:** Netlify deploy into main; first live Pastis audits;
  React port; Apply, re-check and monitoring; Quad chosen and its fact sheet, prompt grid
  and live check added; fresh simulator validation.
- **Fri night–Sat 12-13 morning:** Quad full audit; lift-test candidates and the
  ChatGPT-lane tournament; publishable FAQ; ordinary-search simulator; staged scan with
  competitor map; mentions list; variance studies; Whop checkout; report pages; Apply
  agent; final polish. Quad live-page experiment checkpoints compressed to fit the
  08:00 deadline (`experiments/quad-events-1/design.json`).
- **After the deadline (12-13 later):** Netlify CLI deploy fix, paste formatting, report
  motion, Apply agent timeout. Open: #112 (Apply sheet, scrolling, score, rivals), #114
  (Beat The Bomb day 2), #54 (Quad unchanged-site comparison, closed unmerged).

## 9. Results worth knowing (and how far they go)

- **Audits:** Quad was named in none of its full-audit answers and AI got most of its
  key facts wrong or missing (`cache/dashboards/quad.json`). Pastis was named in a
  minority of Google AI Mode answers with every checked fact correct.
- **Simulator lift:** the answer-first FAQ beat a do-nothing control on held-out
  prompts in the ChatGPT simulator lane (PR #59). This is a **predicted** lift only.
- **Simulator validation:** calibrated forecasts did **not** pass the pre-registered
  ±5-point equivalence test on fresh questions (`cache/real/pastis-fresh-validation`).
  Never present simulator output as measured visibility.
- **Live page experiment on Quad:** only the baseline (checkpoint 0) is in the repo;
  no post-change checkpoints were recorded, so there is no measured real-world lift.
- **Variance:** real AI answers vary a lot run to run even with nothing changed, hence
  the "likely real vs normal variation" verdict on every re-check.

## 10. Rules that still hold

- No fake reviews, seeded forum posts, bought placements or posing as customers;
  off-site mentions must be disclosed. Outreach is drafted by the tool and sent by
  the owner. No cloaking.
- Report simulator results as predicted, never real.
- Secrets only in env vars. The Bilt track guide PDF contains a checkout client secret:
  never commit, cache or show it.

## 11. Open threads

- Merge or close #112 and #114.
- Run post-change re-audits on Quad (`src/eval/reaudit.ts`) to get a measured result.
- ChatGPT simulator lane from ChatGPT's own searches (#86) is still a proposal.
- Generalise remaining Quad-only scripts so they take any business's audit export.

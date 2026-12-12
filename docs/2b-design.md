# Workstream 2b (fixes and accuracy): design decisions

Written 2026-12-12 by Jayden's 2b session. Updated the same day after Kuljot's 2a
design doc, which accepts A1-A12 (section 1a lists what that changed), and again after
Kuljot's updated plan (section 1b). This file lists every design decision in
2b so it can be compared with 2a (Kuljot's simulator) when 2a starts. Section 1 is the
part 2a has to match. The rest explains why 2b works the way it does.

Code: `src/accuracy/` (fact sheet, extraction, accuracy scoring), `src/fixes/` (lift,
fact-check, strategies, JSON-LD, diagnosis, GPT and Claude rewriters), `src/fixtures/demo.ts`
(made-up businesses used until the partner is picked). Tests: `npm test`.

2b supports two business types (section 9): `restaurant_bar` (the agreed scope) and
`online_service` (a website with no storefront, shaped like Quad). The simulator
interface (section 1) is the same for both.

---

## 1. What 2a must match (compatibility checklist)

2b calls only `simulate()` from 2a, plus `withEditedSnapshot()` and the shared types.
Each item below is an assumption 2b makes about 2a. If 2a does it differently, one of
the two needs to change.

| # | 2b assumes | Where 2b relies on it | If 2a differs |
|---|---|---|---|
| A1 | `simulate(prompts, set, { engine, orders, seed })` returns one `AnswerRecord` per prompt per order, with `prompt` set to the prompt **id** and `run` set to the order index 0..orders-1 | `lift.ts` groups records by `prompt`; resampling treats each prompt as one data point | Lift ranges are wrong |
| A2 | **Paired runs:** the same `seed` and `orders` give the same shuffled source orders for every prompt, whatever pages the set holds. Only the edited page's text differs | All before/after comparisons | Noise looks like lift; the negative control fails |
| A3 | An edited page keeps its **position** in each prompt's context. `withEditedSnapshot()` swaps `id` for `id~edit` in place; 2a's shuffle must work on positions (or on the original id), not on the new id string | Pairing | Edited runs see different orders than baseline runs |
| A4 | `simulate()` reads only `set.context[promptId]` and `set.snapshots`. It never fetches or searches during a run. The frozen set is about 8 pages per prompt (cited URLs, plus own site, Google Business Profile and Yelp, topped up from a located search) | Diagnosis edits only pages already in the set | Edits may not reach the generator, or fresh pages leak in |
| A5 | Prompts missing from `set.context` or with an empty context return `status: "no_answer"` records, not an exception | Partial sets in tests and fast mode | A run crashes |
| A6 | `businesses_mentioned_in_order` uses canonical business ids from the same `Business[]` list (via `findMentions()`), and `source: "simulated"`, `snapshot_set_id: set.id` | `scoreVisibility()`; the dashboard labels "predicted" | Mention counts don't line up |
| A7 | `status: "error"` for a failed generator call; never a fake empty answer | Errors are skipped, not scored as losses | Errors look like the business losing |
| A8 | One generator per engine: Claude Haiku stands in for `google_ai_mode`; a GPT model for `chatgpt` only once a comparable real ChatGPT audit exists. Fast mode calls `google_ai_mode` only | `PairedOptions.engines` | — |
| A9 | `simulate()` can be called concurrently (2b sends the baseline and every candidate in parallel) and handles its own rate limiting | `runFixTournament` uses `Promise.all` | Rate-limit errors |
| A10 | The generator is as deterministic as it can be for a given (prompt, order, seed): temperature 0, or a seed passed to the model where supported | Negative control | The footer edit shows "lift" |
| A11 | Snapshot `kind` and `business_id` are set: `own_site`, `google_business_profile`, `yelp` with `business_id` for the business's pages; `listicle` for best-of lists | Fixes only edit `own_site`, `google_business_profile`, `yelp`; diagnosis checks owner and kind | Fixes get refused or edit the wrong page |
| A12 | 2a owns calibration (correlating simulated and real mention rates across every business named, competitors included, compared with real-run-to-real-run agreement). 2b does not compute it | — | — |

**Snapshot text:** 2b's structured-data fix inserts the JSON-LD as a fenced
```` ```html ```` block right after the page's title (near the top, so 2a's per-page
budget cannot clip it). 2a should pass it to the generator as-is
(engines read JSON-LD). If 2a strips code blocks, structured data will always show no lift.

**Call budget, fast mode** (10 prompts, 3 orders, AI Mode only, 3 candidates): 30
baseline + 54 candidates on tuning prompts + 12 winner on held-out + 12 negative
control on held-out = **108 generator calls**, under Kian's 120 estimate, plus 3 per
prompt reading the best-of list for the positive control. Concurrency: see 1b.

### 1a. After comparing with 2a's design (2026-12-12)

| Point | 2a says | 2b's position |
|---|---|---|
| Concurrency | At most 3 generator calls at once per process; identical in-flight requests are shared | **Superseded by 1b.** Was a conflict with fast mode: 2b's run is two phases (84 then 24 calls), about 36 rounds at 3 at a time, so 2 to 3 minutes needs each call under about 3 to 5 seconds. Kian's estimate assumed 20 at once. Ask: make the cap configurable (10 to 20 for the demo, within rate limits), then time a cold fast-mode run |
| Determinism (A10) | Temperature 0, but live outputs can still vary; exact replay uses saved generations | Compatible. The negative-control rule (under 10 points, range includes zero) tolerates that noise, and the footer edit becomes the measure of it. The demo replays saved generations |
| Positive control | Jayden runs the "added to a cited best-of list" what-if; if it consistently fails, inspect the paired answers before presenting a winner | **Added.** `runFixTournament` takes an optional `positiveControl` (from `whatIfListed()`), runs it on every prompt whose frozen set holds the list (both splits, reusing the baseline), and adds a warning, not a gate, when it shows no upward lift (changed in 1b; was "under 10 points"). Fast-mode cost: 3 more calls per prompt that reads the list |
| Errors and coverage (A7) | Invalid citations become `error` rows; the scorer reports coverage | **Added.** Every `LiftEstimate` carries `coverage` (total, scored, error, no_answer) on both sides, and `formatLift()` prints the not-scored counts |
| Headline pooling | 2b pools binary mentions over scored answers, no median of 3 | Matches |
| Tracing evidence | A simulator excerpt is evidence about a prediction only | Agreed: `outdated` and `conflated` evidence must come from workstream 1's tracing of **real** answers |
| Partner | Beat the Bomb is a candidate (contact: marketing) | **Flag:** an escape-room game venue, not a restaurant or bar near the venue. The prompt grid, onboarding scope, accuracy questions (main-course price, vegetarian options) and `Restaurant` JSON-LD all assume food and drink in the Meatpacking District. Team decision |

### 1b. After Kuljot's updated plan (2026-12-12)

| Point | 2a's updated plan | What 2b changed |
|---|---|---|
| Generators (A8) | Claude Haiku simulates AI Mode. No Gemini. GPT simulates ChatGPT only once Kian has a comparable real ChatGPT audit | Nothing in 2b's code depends on the model; A8 updated |
| Keys | The "no new keys" rule is dropped; the team uses its existing Claude and OpenAI accounts | Rewriter can now be switched on (section 3) |
| Concurrency | The 3-at-a-time cap is gone: cap concurrency, preflight tokens, and time a cold fast-mode run | 2b still sends its calls in parallel and leaves the cap to `simulate()`; the 2-to-3-minute target is measured, not assumed |
| Page budgets | Each page's text budget is fixed from the baseline; an edit that gets clipped is flagged | Structured data moved from the end of the page to right after the title. Every `Rewrite` carries `warnings`, with one when it is more than 1.25x the original length. LLM prompt rule: key facts in the first paragraph, about the original length |
| Positive control | Should show directional lift | Warning only when its lift is zero, negative or unscored (not "under 10 points") |
| Rewriter family | Haiku simulates | **GPT is the default rewriter**, so the model writing the fix is not the same family as the model judging it. Claude only when chosen explicitly (section 3) |
| Accuracy | Simulated answers are extractive (business name plus quoted text) | Accuracy scoring (section 8) runs on **real** engine answers only; simulated answers are not scored for accuracy |

Not covered by either doc yet: re-asking the 8 accuracy questions in the simulator
after a fix (the planning doc's "correct the snapshots, ask again"). `simulate()` takes
visibility prompts; accuracy would need either `Prompt`-shaped accuracy questions or a
second entry point.

---

## 2. Lift and the "is it real" rule

| Decision | Choice | Why |
|---|---|---|
| Metric | Headline mention rate from the shared `scoreVisibility()`, after minus before, in percentage points | Same number as the dashboard headline |
| Pairing | Same frozen pages, orders and seed before and after | Kian's answer 4; removes run-to-run noise |
| Unit of resampling | The prompt. 95% range = 2.5th and 97.5th percentiles of 2000 resamples of prompts with replacement, pooled rate recomputed each time; seeded PRNG so ranges are reproducible | Kian's answer 4 |
| Choosing the winner | Highest lift on **tuning** prompts only. Ties go to the earlier strategy in the list | Planning doc: held-out lift is reported on prompts the winner wasn't picked on |
| Reporting | The winner's lift on **held-out** prompts only. Losing candidates are never run on held-out prompts, so nothing about held-out can leak into the choice and calls are saved | Same |
| "Real" lift | Lift ≥ 10 points **and** the negative control shows no lift | Kian's answer 4 |
| "No lift" for the control | Control lift under 10 points in absolute value **and** its 95% range includes zero | My reading of "shows no lift"; the range check catches a small but consistent bias. **Open for team review** |
| Positive control | "What if a cited best-of list included the business", on every prompt reading that list. Should move the right way; if its lift is zero, negative or unscored, the verdict carries a warning to inspect the paired answers. Not a gate | 2a design, section 5; updated plan (directional) |
| Coverage | Errors and no-answer rows are excluded from rates and shown next to every lift | 2a design, A7 |
| Negative control edit | A footer line ("Site updated. All rights reserved.") added to the business's own page, run on the same held-out prompts | Planning doc's negative control |
| Wording | Always "predicted", never "real" visibility (`formatLift()`) | Rules in CONTEXT.md |

**Known limit:** fast mode has only 4 held-out prompts (6 tuning). Its 95% range will be
wide and will often fail the bar even for a good fix. Proposal: report the headline lift
from a full 50-prompt run (20 held-out), and use the fast-mode run on stage as an
illustration.

## 3. Rewrite strategies

| Strategy | Pages | Needs LLM | What it does |
|---|---|---|---|
| Answer-first FAQ | Own site | No (template) | Lead sentence (what and where) after the title, then FAQ answers to the 8 accuracy topics, all from the fact sheet |
| Structured data | Own site | No (template) | schema.org JSON-LD built only from the fact sheet, inserted right after the title |
| Content improvement | Own site, Google Business Profile, Yelp (online service: own site) | Yes | Fills gaps (what, where, when, price, reservations, diet, access) in plain sentences |
| Authoritative tone | Own site, Google Business Profile, Yelp (online service: own site) | Yes | Clear, factual voice; no new claims |

- **Fast mode** runs answer-first FAQ, structured data and content improvement (3 rewrites, Kian's budget). Full runs use all 4.
- **Only pages the owner controls** can be fixed: own site, Google Business Profile, Yelp (Kian's answer 1). Best-of lists and press are refused by `generateRewrite()` and only appear as labelled what-ifs.
- **LLM is pluggable** (`LlmRewriter`, `src/fixes/llm.ts`). **Default: GPT** (`gpt-4.1`, OpenAI Chat Completions, temperature 0), used when `OPENAI_API_KEY` is set. Why GPT: Haiku simulates AI Mode, and a Claude rewriter judged by a Claude simulator risks same-family bias (the fix "sounds right" to its own family). **Claude** (`claude-opus-5-5`, effort `medium`, server-side refusal fallback on) runs only with `REWRITE_LLM=claude`; it is never picked silently. `REWRITE_LLM=off` forces templates only; `REWRITE_MODEL` changes the model. Without credentials only the two template strategies run. No key is in the repo. Every rewrite is cached by provider, model and prompt so a demo replays the approved text (`CACHE_ONLY=1` makes a miss an error). Refusals, cut-off output (`length`) and empty output are errors, not rewrites.
- **Length:** a rewrite more than 1.25x the original carries a warning, because 2a fixes each page's text budget from the baseline and may clip the end (section 1b).
- **Google Business Profile** descriptions are clipped at the last full sentence within 750 characters.
- **Prompt rules for LLM rewrites:** only facts from the fact sheet or the original page; no quotes, reviews, awards, rankings, statistics or percentages unless already in the original word for word; no keyword stuffing; keep the owner's voice; key facts in the first paragraph and about the original length. This is also the guard against gaming our own generator (Kian's question 9).

## 4. Fact-check before testing

Every rewrite, template or LLM, goes through `factCheckRewrite()` before it is simulated.
Unsupported sentences are **removed**, not repaired, and listed for the owner.

| Claim type | Supported when |
|---|---|
| Times | The time appears in the fact sheet hours or on the original page |
| Prices | The amount appears on the original page or falls inside the fact sheet's typical-main range |
| Phone numbers | Last 10 digits match the fact sheet or the original page |
| Other numbers (years, counts, ratings) | The number appears in the fact sheet or the original page |
| Percentages and statistics | Verbatim on the original page |
| Quotes (12+ characters in quotation marks) | Verbatim on the original page |
| Awards and rankings ("award-winning", "Michelin", "voted", "#1", "best … in NYC", "rated 4.9 stars") | The phrase is on the original page |

Fenced code blocks (our JSON-LD) are skipped because they are built from the fact sheet.

## 5. Fixes the owner can apply today

`buildFixPackage()` turns an approved rewrite into: where to paste it (website, Google
Business Profile > Description, Yelp > About the business), the exact text, and for the
website the JSON-LD `<script>` tag for the page's `<head>`. Nothing is published by us
(deploy step = present for approval).

## 6. Diagnosis experiments

| Experiment | Kind | Rule |
|---|---|---|
| Remove a competitor's FAQ section | diagnosis | Competitor page only, and only if it is already in the frozen set |
| Add missing hours to the business's page or listing | diagnosis | Target's page only; refused if the page already lists hours |
| What if a cited best-of list included the business | what-if (also the positive control) | Listicle pages only; labelled "not a fix" |
| Footer edit | negative control | Must show no lift |

Each experiment runs paired, on the prompts whose frozen context holds the edited page
(both splits: diagnosis is about cause, not choosing a fix).

## 7. Fact sheet

- **Facts:** address, phone, hours (per day: open/close or closed), typical main price range plus "$"-band mapping, reservations (yes/no and channels), vegetarian options, wheelchair access. Plus name, aliases, area name, website, cuisine.
- **Pre-fill:** per field, the value most sources agree on. Ties go to Google Business Profile, then own site, then Yelp (Google Business Profile is the most-cited local source, Kian's answer 1).
- **Disagreement:** flagged per field when sources give different values after normalising (phone digits, street spelling, key order). The confirm screen shows every reading and its URL.
- **Confirm:** the owner confirms or corrects every field; an empty field blocks confirmation. Accuracy scoring refuses an unconfirmed sheet.
- **Times** are 24h "HH:MM"; a close of "00:00" or "01:30" means after midnight.

## 8. Accuracy scoring

- **Real answers only:** 2a's simulated answers are extractive (name plus quote), so accuracy is scored on real engine answers, not simulated ones.
- **Questions:** the 8 in `prompts/accuracy_questions.json`, rendered as "{name} in {area_name}". The identity question is not scored.
- **No LLM judge.** Rule-based extractors pull one typed value per answer: address (number + street, normalised), phone (last 10 digits), closing time (minutes after midnight; "midnight" = 00:00), Monday open/closed with times, USD price range (or a "$$" band via the fact sheet), reservations (yes/no + channel), yes/no from the opening sentence.
- **Labels:** no value or a hedge → `missing_or_hedged`; match → `correct`; otherwise `wrong`, unless tracing evidence is passed. `outdated` and `conflated` need the traced paragraph (from workstream 1), and the same wrong value must be extractable from it; otherwise the label stays `wrong`.
- **Rule choices to review:** reservations naming no channel still counts as a correct "yes"; if channels are named, at least one must be on the sheet (extra ones such as "or call" are allowed); Monday hours are the earliest open to the latest close over every range for that day (answers list meal periods); price takes the first range in the answer ("between $26 and $46" counts); Monday "open" without both times counts as wrong; price is correct if ranges overlap.
- **Checked on real answers (2026-12-12):** on 6 real Google AI Mode answers about Pastis, labelled by Claude and confirmed by the team, the scorer first agreed on 3 of 6 and, after the three rule changes above, on 6 of 6. Those changes were made on the same answers, so the 6 of 6 is not an independent test. The unchanged scorer was then run on 6 fresh ChatGPT answers: **4 of 6 (the independent number)**. Two more fixes followed (AM/PM named once applies to both ends of a range; a walk-in tip no longer overrides a clear "yes" on reservations), giving 12 of 12, again in-sample. **The next independent number needs a fresh round** (a second run of both engines, or another business).
- **Summary:** per fact, the most common label across engines and runs; ties go to the worse label (conflated > outdated > wrong > missing > correct). Headline: "6 of 8 facts correct". Error rows are skipped. Never mixed into the mention rate.

## 9. Business types

| | `restaurant_bar` | `online_service` (e.g. Quad) |
|---|---|---|
| Facts | address, phone, hours, typical main price, reservations, vegetarian options, wheelchair access | website domain, official service of the affiliation (yes/no), free, sign-up channels, shows application deadlines, lists events, mobile app, contact email |
| Extra sheet fields | cuisine | descriptor ("student club website"), one-line description, affiliation ("Columbia University") |
| Questions | `prompts/accuracy_questions.json` | `prompts/accuracy_questions_online_service.json`, named as "{name}, the {descriptor} at {area_name}" because a short name like "Quad" is an ordinary word |
| Source tie-break | Google Business Profile, own site, Yelp | own site, app store, other |
| Pages a fix may edit | own site, Google Business Profile, Yelp | own site only |
| Structured data | `Restaurant` | `Organization` + `WebSite`, plus one `Event` per event the owner supplies |
| Extra fact-check rule | none | a sentence calling an unofficial service "official" is removed (questions are exempt) |
| Diagnosis | all four experiments | "add missing hours" does not apply |

Choices to review for `online_service`: "independent" or "student-run" in an answer
counts as "not official"; a sign-up answer is correct if every channel it names is on
the sheet; application deadlines get FAQ text, not markup (schema.org has no deadline
type, and marking deadlines up as events would misuse `Event`). Prompts for an online
service are not written: the 50-prompt grid is food and drink in the Meatpacking
District (Kian and the team own it). The shared name matcher would also count
"the quad" as a mention of Quad; that needs a stricter alias rule agreed by the team.

## 10. Still open

- Fast-mode timing: a cold run under 2a's concurrency cap has not been measured yet (section 1b).
- Partner business and the contact's role (Beat the Bomb is outside the restaurant-and-bar scope; section 1a). Until then 2b uses the made-up "Harbor Test Kitchen" in `src/fixtures/demo.ts`.
- Which GPT model to use for rewrites (`gpt-4.1` by default) and whether to switch it on for the demo (needs `OPENAI_API_KEY` in `.env`).
- Whether Quad (an `online_service`) or a restaurant or bar is the partner; Quad would need its own prompt grid and a stricter name-matching rule.
- Whether the negative-control rule in section 2 is what Kian meant.
- How workstream 1 hands over paragraph-tracing evidence (2b expects the traced paragraph text and source URL per wrong answer, from real answers only).
- Whether to simulate the accuracy questions after a fix, and through which entry point.

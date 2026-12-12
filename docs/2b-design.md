# Workstream 2b (fixes and accuracy): design decisions

Written 2026-12-12 by Jayden's 2b session. This file lists every design decision in
2b so it can be compared with 2a (Kuljot's simulator) when 2a starts. Section 1 is the
part 2a has to match. The rest explains why 2b works the way it does.

Code: `src/accuracy/` (fact sheet, extraction, accuracy scoring), `src/fixes/` (lift,
fact-check, strategies, JSON-LD, diagnosis), `src/fixtures/demo.ts` (a made-up
business used until the partner is picked). Tests: `npm test`.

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
| A8 | One generator per engine: a Gemini model for `google_ai_mode`, a GPT model for `chatgpt`. Fast mode calls `google_ai_mode` only | `PairedOptions.engines` | — |
| A9 | `simulate()` can be called concurrently (2b sends the baseline and every candidate in parallel) and handles its own rate limiting | `runFixTournament` uses `Promise.all` | Rate-limit errors |
| A10 | The generator is as deterministic as it can be for a given (prompt, order, seed): temperature 0, or a seed passed to the model where supported | Negative control | The footer edit shows "lift" |
| A11 | Snapshot `kind` and `business_id` are set: `own_site`, `google_business_profile`, `yelp` with `business_id` for the business's pages; `listicle` for best-of lists | Fixes only edit `own_site`, `google_business_profile`, `yelp`; diagnosis checks owner and kind | Fixes get refused or edit the wrong page |
| A12 | 2a owns calibration (correlating simulated and real mention rates across every business named, competitors included, compared with real-run-to-real-run agreement). 2b does not compute it | — | — |

**Snapshot text:** 2b's structured-data fix appends the JSON-LD as a fenced
```` ```html ```` block to the page's Markdown. 2a should pass it to the generator as-is
(engines read JSON-LD). If 2a strips code blocks, structured data will always show no lift.

**Call budget, fast mode** (10 prompts, 3 orders, AI Mode only, 3 candidates): 30
baseline + 54 candidates on tuning prompts + 12 winner on held-out + 12 negative
control on held-out = **108 generator calls**, under Kian's 120 estimate.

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
| Structured data | Own site | No (template) | schema.org `Restaurant` JSON-LD built only from the fact sheet |
| Content improvement | Own site, Google Business Profile, Yelp | Yes | Fills gaps (what, where, when, price, reservations, diet, access) in plain sentences |
| Authoritative tone | Own site, Google Business Profile, Yelp | Yes | Clear, factual voice; no new claims |

- **Fast mode** runs answer-first FAQ, structured data and content improvement (3 rewrites, Kian's budget). Full runs use all 4.
- **Only pages the owner controls** can be fixed: own site, Google Business Profile, Yelp (Kian's answer 1). Best-of lists and press are refused by `generateRewrite()` and only appear as labelled what-ifs.
- **LLM is pluggable** (`LlmRewriter`), because the team rule is no new API keys for now. Without one, only the two template strategies run. Provider and key are **open**.
- **Google Business Profile** descriptions are clipped at the last full sentence within 750 characters.
- **Prompt rules for LLM rewrites:** only facts from the fact sheet or the original page; no quotes, reviews, awards, rankings, statistics or percentages unless already in the original word for word; no keyword stuffing; keep the owner's voice. This is also the guard against gaming our own generator (Kian's question 9).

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

- **Questions:** the 8 in `prompts/accuracy_questions.json`, rendered as "{name} in {area_name}". The identity question is not scored.
- **No LLM judge.** Rule-based extractors pull one typed value per answer: address (number + street, normalised), phone (last 10 digits), closing time (minutes after midnight; "midnight" = 00:00), Monday open/closed with times, USD price range (or a "$$" band via the fact sheet), reservations (yes/no + channel), yes/no from the opening sentence.
- **Labels:** no value or a hedge → `missing_or_hedged`; match → `correct`; otherwise `wrong`, unless tracing evidence is passed. `outdated` and `conflated` need the traced paragraph (from workstream 1), and the same wrong value must be extractable from it; otherwise the label stays `wrong`.
- **Rule choices to review:** reservations naming no channel still counts as a correct "yes"; Monday "open" without both times counts as wrong; price is correct if ranges overlap.
- **Summary:** per fact, the most common label across engines and runs; ties go to the worse label (conflated > outdated > wrong > missing > correct). Headline: "6 of 8 facts correct". Error rows are skipped. Never mixed into the mention rate.

## 9. Still open

- Partner business and the contact's role. Until then 2b uses the made-up "Harbor Test Kitchen" in `src/fixtures/demo.ts`.
- LLM provider and key for the two LLM rewrite strategies.
- Whether the negative-control rule in section 2 is what Kian meant.
- How workstream 1 hands over paragraph-tracing evidence (2b expects the traced paragraph text and source URL per wrong answer).

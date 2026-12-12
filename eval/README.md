# Evaluating 2b without 2a

2b's accuracy scoring and its rewrites can be tested on a real business now, with
no simulator. Lift (does a fix get the business mentioned more?) still needs 2a.

Test business: **Pastis** (52 Gansevoort Street), a well-known Meatpacking bistro.
It is not the partner and nobody there confirmed the facts. It was picked because
the restaurant moved: OpenTable still lists the original 9 Ninth Avenue address
(closed 2014), so engines can give an outdated answer, which tests the `outdated` label.

Files in `businesses/pastis/`:

| File | What it is |
|---|---|
| `business.json` | Facts read from pastisnyc.com, the Michelin Guide and OpenTable, with source URLs. `unverified` lists facts nobody has confirmed (wheelchair access: the site's accessibility page has no access details): they are not scored. Vegetarian options were confirmed on 2026-12-12 against the site's vegetarian guide |
| `pages/own_site.md` | The website text the rewrites start from: the real pastisnyc.com homepage, copied from the browser by the team on 2026-12-12 (it lists hours, address and phone but no menu prices). Add `google_business_profile.md` or `yelp.md` the same way |
| `planted.json` | Sentences planted in a fake rewrite to test the fact-check: invented ones it should remove, true ones it should keep |
| `answers.json` | Where you paste real engine answers and your own labels |

## 1. Accuracy scoring (about 20 minutes, no keys)

1. `npm run eval:questions -- pastis` prints the 9 questions and writes `answers.json`.
2. Ask each question in a fresh, signed-out chat: Google AI Mode first, then ChatGPT.
   Paste the full answer into `answer`. Then, before running the scorer, write your
   own label in `my_label`: `correct`, `wrong`, `outdated`, `conflated` or `missing_or_hedged`.
   Use the fact sheet in `business.json` as the truth.
3. Optional: for an answer that gives the old address, set `evidence` to
   `{"kind": "outdated", "source_url": "https://www.opentable.com/pastis", "paragraph": "9 Ninth Avenue, New York, NY 10014"}`.
4. `npm run eval:accuracy -- pastis` writes `out/accuracy-report.md`.

**The number to watch is agreement**: how often 2b's automatic label matches yours.
Read the disagreements first: each one is either an extractor bug or a rule to
change. Add a second run per engine (copy the entries, `run: 2`) for more data.

### Results so far (Pastis, 2026-12-12)

| Round | Answers | Scorer agreed with the labels | Independent? |
|---|---|---|---|
| Google AI Mode, from 2a's handoff | 6 scored | 3 of 6, then 6 of 6 after three fixes | Only the first number |
| ChatGPT, pasted by the team | 6 scored | 4 of 6 with the scorer unchanged, then 12 of 12 overall after two fixes | Only the 4 of 6 |
| ChatGPT round 2 (`run: 2`), from the team's PDF | 6 scored | 6 of 6 with the scorer unchanged (labels pending team review) | Yes |

The first two rounds were used to fix the scorer, so neither can measure it again.
Round 2 of ChatGPT was labelled and scored before any change, so its 6 of 6 is the
first held-out number. It is small (6 answers, one engine, all correct, so it never
tests `wrong`/`outdated`), and one of the six is right for the wrong reason: the
price answer writes "35–45" without a `$`, so the extractor skipped it and read the
whole menu table ($29-$74), which still overlaps the sheet's $28-$46. Treat it as
6 of 6 on labels, 5 of 6 on extraction. That held-out result stays as recorded; the
no-`$` range was fixed afterwards (team OK, 2026-12-12), so round 2 is now in-sample too
and the extractor reads its price as $35-$45.
For the next honest number, collect a fresh round (`run: 2` for both engines, or a
different business) and score it **without changing the scorer first**.

## 2. Rewrites and fact-check (1 minute to run, 15 to review)

`npm run eval:rewrites -- pastis` writes `out/rewrite-review.md`:

- **Fact-check test (automatic):** how many planted invented claims were removed
  and how many true ones were wrongly removed.
- **Rewrites to review:** every strategy on every page, paste-ready, with what the
  fact-check removed, warnings, and a checklist to tick. The two LLM strategies run
  only when `OPENAI_API_KEY` is set in `.env` (or `REWRITE_LLM=claude`); otherwise
  templates only.

## Quad (the partner)

`businesses/quad/` holds Quad's fact sheet (joinquad.ai, an online service). Facts come
from joinquad.ai, its Terms and a Spectator article; `free` and `lists_deadlines` come
from the team (founder contact) because no public page states them, as `corrections_source`
records. The contact email is a flagged disagreement (support@ in the footer, admin@ in
the Terms). Run `npm run eval:questions -- quad` for the 9 questions.

## Another business

Copy `businesses/pastis/` to `businesses/<id>/`, edit `business.json` and the pages,
and pass `<id>` to the commands.

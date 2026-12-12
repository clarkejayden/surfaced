# Prompt grid and question rules

Draft v0.1. Language-neutral: the pipeline only reads `prompts.json` and
`accuracy_questions.json`. Items marked **OPEN** need a team decision.

## Files

| File | What it is |
| --- | --- |
| `grid.json` | The grid spec: area, intents, qualifiers, phrasings, split and fast-mode rules |
| `prompts.json` | The expanded prompt list the pipeline runs (generated, don't edit by hand) |
| `build_prompts.py` | Regenerates `prompts.json` from `grid.json` (no dependencies, easy to port) |
| `accuracy_questions.json` | Factual questions that name the business, checked against the fact sheet |

## Visibility prompts (the grid)

1. **Grid, not a list.** 5 intents × 5 qualifiers × 2 phrasings = 50 prompts.
   Every combination exists, so the effect of one qualifier or one phrasing can be
   read off by comparing cells that differ only in that dimension.
2. **Written as a customer would, never as the business would.** Prompts describe
   a need ("date night", "open late"), never a business's own taglines.
3. **Never name the target business** in a visibility prompt, nor its website.
   Prompts that name it belong in the accuracy set.
4. **Location twice.** Every prompt names the area in its text, and every API call
   also sets the searcher's location (`area.api_location` / `api_coordinates`).
   Some engines may ignore one or the other; doing both keeps runs comparable.
5. **Frozen before the baseline.** Once real runs start, the grid version is bumped
   to v1 and never edited. A change makes a new version, and results from different
   versions are never compared.
6. **Repeat runs.** Each prompt runs `runs_per_prompt` times (3) on each engine,
   because answers vary from run to run.
7. **Held-out split.** Tuning prompts (30) are the only ones used to choose a
   winning rewrite. Holdout prompts (20) are the only ones used to report its lift.
   The split is fixed by the rule in `grid.json`, so nobody can move prompts
   between sets after seeing results. The 60/40 ratio was accepted on 2026-12-12.
8. **Fast mode.** 10 prompts, one per intent × phrasing cell, for the live
   onboarding. It includes both tuning and holdout prompts.
9. **New area or category.** Change `area` (and the intents for a non-restaurant
   category) and regenerate. Decided 2026-12-12: live onboarding covers
   restaurants and bars near the venue (Bilt NYC, 837 Washington Street,
   Meatpacking District) only; other categories are roadmap.

Known rough edge: some combinations read oddly (a bar "with vegetarian options").
Kept on purpose so the grid stays complete; drop the qualifier for the drinks
intent only if the team prefers natural wording over a full grid.

## Quad grid

`grid_quad.json` is the grid for Quad (joinquad.ai), the partner business: 5 intents
(club events, clubs to join, application deadlines, an events app, things to do on
campus) × 5 qualifiers × 2 phrasings at Columbia, same split and fast-mode rules.
Starter draft approved by Kian on 2026-12-12. Regenerate with
`python3 build_prompts.py grid_quad.json prompts_quad.json`. The pipeline still reads
`prompts.json` (restaurants) until the team switches it. `quad_word_risk` lists the
intents and qualifiers whose answers may use "quad" for something else (a campus quad,
Barnard's first-year Quad, unrelated Quad apps), for the stricter alias rule.

## Accuracy questions

1. **About 8 facts:** address, phone, Friday closing time, Monday hours, price,
   reservations, vegetarian options, wheelchair access. They match the fact sheet
   the owner confirms. A ninth, `identity`, checks the engine has the right business.
2. **Name plus neighbourhood** in every question ("<name> in the Meatpacking District"),
   as a customer would ask.
3. **Structured comparison.** Extract a typed value (time, phone digits, price
   range, yes/no) and compare it by the rule in the file. No LLM judge on whole
   answers.
4. **Labels:** `correct`, `wrong`, `outdated`, `conflated`, `missing_or_hedged`.
   `outdated` and `conflated` need evidence from paragraph tracing (the older
   source, or the other business); without it the label is `wrong`.
5. Accuracy answers are **never** counted in visibility rates.

## Scoring decisions (2026-12-12)

- **Headline score = mention rate:** answers that name the business over clean
  discovery answers (all runs, both engines), always shown with raw counts
  ("named in 9 of 60 answers"). Average rank, share of voice and citation rate
  sit behind it as supporting metrics.
- **Accuracy is a second pillar, scored separately** ("6 of 8 facts correct"),
  never mixed into the headline score.

## Not decided here

- Competitor comparison prompts ("X vs Y") are left out until the baseline shows
  who the competitors are.

## Credit

Rules 2, 3 and the separate brand-accuracy question follow String's
[AI visibility skill](https://github.com/usestring/tools/blob/main/skills/string-ai-visibility/SKILL.md)
(MIT licence), adapted for local businesses, repeated runs and a held-out split.

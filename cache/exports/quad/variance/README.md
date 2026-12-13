# How much real AI changes on its own (Quad, Columbia)

Nothing was edited. The same 50 questions, from the same spot (Columbia, 1 km radius), asked three times on each day:

- **Dec 12:** the existing audit ([../raw.json](../raw.json)): Google AI Mode and ChatGPT.
- **Dec 13:** Google AI Mode again ([raw-2026-12-13.json](raw-2026-12-13.json)): 150 answers, 0 errors, about $0.36 of String credit.

All answers are scored with one roster built from [businesses.json](../businesses.json). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | Quad named | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| ChatGPT, same day | 150 | 0 | 45% | 54% | 51% |
| Google AI Mode, same day (Dec 12) | 150 | 0 | 28% | 40% | 41% |
| Google AI Mode, same day (Dec 13) | 150 | 0 | 30% | 46% | 46% |
| Google AI Mode, a day apart | 450 pairs | | 30% | 43% | 40% |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **Most of the variation is between runs, not between days.** Two Google AI Mode answers a day apart are as alike as two from the same hour. A business's share of answers moved by at most 4 points between the days.
- **A 10-question check has a noise floor of about ±2.** Take a business real AI names regularly (for at least 5 of the 50 questions per run), pick 10 questions and compare two runs with nothing changed. Its "named in k of 10" moves:
  - by 1 or more in 53–66% of draws;
  - by 2 or more in 12–20%;
  - by 3 or more in 2–4%.
  So a move of 1 or 2 is usually noise, and 3 or more out of 10 is likely to be real for most businesses. The exact threshold depends on the comparison: see [How the re-check uses this](#how-the-re-check-uses-this). (2,000 random 10-question sets for each pair of runs, seed 19.)
- **Quad is named in none of the 450 real answers.** For Quad, then, any real mention after a fix would be a signal. For businesses that are already named, the ±2 floor applies.

## How the re-check uses this

The live re-check and the weekly monitor label each result **likely real** or **within normal variation** ([src/pipeline/recheck-noise.ts](../../../../src/pipeline/recheck-noise.ts)). The size of move needed isn't fixed at 3. It is worked out for each comparison from:
- the number of questions compared;
- how many answers each side has per question;
- how often AI names the business;
- how alike its repeat answers are. The default is 0.46, measured on the Google AI Mode answers here. When a full report asked each question 3 times, the business's own repeat answers are used instead.

**The cutoff is 10% two-sided.** A move counts as likely real when checks with nothing changed reach it at most 5% of the time in that direction (`FALSE_ALARM`). This gives:

| Comparison | Never named (0 of 150) | Named in 10–30% of answers | Named in about 50% |
| --- | ---: | ---: | ---: |
| 10 × 1 vs 10 × 1 | 1 | 3 | 4 |
| 50 × 3 report vs 10 × 1 re-check | 1 | 3 | 3 |
| 50 × 3 vs 50 × 3 | 2 | 4–6 of 50 | 6 of 50 |

On these answers the rule is stricter than its cutoff. Run on random 10-question re-checks of the regulars with nothing changed, it calls **1.9–4.9%** of them likely real (300 draws per business, seed 19, in [recheck-noise.test.ts](../../../../src/pipeline/recheck-noise.test.ts)):

| Comparison | Called likely real |
| --- | ---: |
| AI Mode, 10 × 1 vs 10 × 1, same day | 3.3% |
| AI Mode, 10 × 1 vs 10 × 1, a day apart | 4.6% |
| AI Mode, 50 × 3 report vs 10 × 1 re-check | 4.9% |
| AI Mode, 50 × 3 vs 50 × 3, a day apart | 1.9% |
| ChatGPT, 10 × 1 vs 10 × 1 | 2.9% |

Across every business named at least once, the rate is 1.6% or less.

## Reproduce

```sh
npx tsx src/eval/real-variance.ts cache/exports/quad            # analysis only, no calls
STRING_API_KEY=... npx tsx src/eval/real-variance.ts <export-dir> collect   # any business: a new day of AI Mode answers
```

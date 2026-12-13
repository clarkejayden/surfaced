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
  So only a move of 3 or more out of 10 is likely to be real; a move of 1 or 2 is usually noise. (2,000 random 10-question sets for each pair of runs, seed 19.)
- **Quad is named in none of the 450 real answers.** For Quad, then, any real mention after a fix would be a signal. For businesses that are already named, the ±2 floor applies.

## Reproduce

```sh
npx tsx src/eval/real-variance.ts cache/exports/quad            # analysis only, no calls
STRING_API_KEY=... npx tsx src/eval/real-variance.ts <export-dir> collect   # any business: a new day of AI Mode answers
```

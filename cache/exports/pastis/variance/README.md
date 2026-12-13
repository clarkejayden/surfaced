# How much real AI changes on its own (Pastis, Meatpacking District)

Nothing was edited. The same 50 questions, from the same spot (Meatpacking District, 1 km radius), asked three times on each day:

- **Dec 12:** the existing audit ([../raw.json](../raw.json)): Google AI Mode only.
- **Dec 13:** Google AI Mode again ([raw-2026-12-13.json](raw-2026-12-13.json)): 150 answers, 0 errors, about $0.36 of String credit.

All answers are scored with one roster built from [businesses.json](../businesses.json). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | Pastis named (per run, of 50) | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode, same day (Dec 12) | 150 | 7, 8, 8 | 27% | 40% | 37% |
| Google AI Mode, same day (Dec 13) | 150 | 5, 9, 13 | 31% | 45% | 41% |
| Google AI Mode, a day apart | 450 pairs | | 23% | 35% | 30% |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **Most of the variation is between runs, but a day adds a little.** Two answers a day apart share 23% of their names, against 27–31% for two from the same day; cited sites repeat 30% of the time against 37–41%. Quad's answers a day apart were as alike as same-day ones, so for Pastis the day itself added some drift. A business's share of answers still moved by at most 7 points between the days (RH Rooftop Restaurant, 10% to 3%); Pastis went from 15% to 18%.
- **A 10-question check has a noise floor of about ±2, as for Quad.** Take a business real AI names regularly (for at least 5 of the 50 questions per run: 11 businesses on Dec 12, 6 on Dec 13, 12 across the two days), pick 10 questions and compare two runs with nothing changed. Its "named in k of 10" moves:
  - by 1 or more in 60–64% of draws;
  - by 2 or more in 16–21%;
  - by 3 or more in 3–6%.
  Quad's were 53–66%, 12–20% and 2–4%: the same picture, a little wider. A move of 1 or 2 out of 10 is usually noise; a move of 3 or more is likely real for most businesses. (2,000 random 10-question sets for each pair of runs, seed 19.)
- **Pastis itself is one of the noisiest.** It was named for 7, 8 and 8 questions on Dec 12 and for 5, 9 and 13 on Dec 13: anywhere from 5 to 13 of 50 with nothing changed. Among the Dec 13 runs its own 10-question check moved by 2 or more in 36% of draws and by 3 or more in 12%, so for Pastis even a move of 3 out of 10 can be noise. A before/after check for Pastis needs more questions or more runs than for Quad, which real AI never named.

| Pastis's own 10-question check | Moved by 1+ | 2+ | 3+ |
| --- | ---: | ---: | ---: |
| Dec 12 runs | 65% | 19% | 3% |
| Dec 13 runs | 77% | 36% | 12% |

## Reproduce

```sh
npx tsx src/eval/real-variance.ts cache/exports/pastis            # analysis only, no calls
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/real-variance.ts <export-dir> collect   # any business: a new day of AI Mode answers
```

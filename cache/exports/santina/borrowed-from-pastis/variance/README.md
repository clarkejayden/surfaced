# How much real AI changes on its own (Santina, Meatpacking District)

Santina has no full audit yet, only one live check on Dec 13 ([../../2026-12-13T00-22-15-616Z](../../2026-12-13T00-22-15-616Z/)). That check wasn't a new answer: it replayed the answers fetched on Dec 12 at 05:38 UTC for Pastis's audit (its run 0), because the site only asks AI again when a check is marked fresh. One run is too little to measure change anyway. But those 10 questions are 10 of Pastis's 50, with the same ids and asked from the same spot (Meatpacking District, 1 km radius), and Pastis's audit asked them three times on each of two days. Google AI Mode answers the question and the place, not the business asking, so those are Santina's answers too.

The answers are **borrowed from Pastis's export**, with no new calls:

- **Dec 12:** [../raw.json](../raw.json): 30 answers (10 questions × 3 runs), from [Pastis's audit](../../../pastis/raw.json).
- **Dec 13:** [raw-2026-12-13.json](raw-2026-12-13.json): 30 answers, from [Pastis's second day](../../../pastis/variance/raw-2026-12-13.json).

All answers are scored with Santina's own roster ([../businesses.json](../businesses.json), Santina first). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | Santina named (per run, of 10) | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode, same day (Dec 12) | 30 | 0, 0, 0 | 39% | 49% | 39% |
| Google AI Mode, same day (Dec 13) | 30 | 0, 0, 0 | 36% | 47% | 36% |
| Google AI Mode, a day apart | 90 pairs | | 27% | 38% | 26% |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **Santina is named in none of the 60 answers.** Its live check is one of them (Pastis's Dec 12 run 0), not extra evidence. As for Quad, any real mention after a fix would be a signal.
- **A day apart is less alike than the same day**, as for Pastis: 27% of names shared against 36–39%, and cited sites repeat 26% of the time against 36–39%.
- **The 10-question check has the same noise floor as Pastis's and Quad's.** This is the live check's own 10 questions, so there's no sampling: for each business named for at least 1 of the 10 in an average run (12 on each day, 16 across the two days), compare its "named in k of 10" between two runs with nothing changed. It moves:

  | Run pairs | By 1+ | 2+ | 3+ |
  | --- | ---: | ---: | ---: |
  | Same day, Dec 12 | 45% | 6% | 0% |
  | Same day, Dec 13 | 67% | 22% | 6% |
  | A day apart | 65% | 17% | 2% |
  | *Pastis, 10 random of its 50* | *60–64%* | *16–21%* | *3–6%* |
  | *Quad, 10 random of its 50* | *53–66%* | *12–20%* | *2–4%* |

  A move of 1 or 2 out of 10 is usually noise; a move of 3 or more is likely real.

## Caveats

- **The sample is small.** Each day has 3 runs, so 3 same-day pairs per business and 9 pairs a day apart. A business's share of answers moved by up to 17 points between the days (Serafina Meatpacking, 20% to 37%), but that's 6 versus 11 of 30 answers. Read the pooled numbers, not single businesses.
- **The roster is Santina's.** It was built from Santina's own live check, so a business AI names that isn't in it isn't counted. Some of Pastis's roster is therefore missing from these counts.
- **Replace this when Santina gets real data.** Once Santina has its own full audit, or a later day of its own live checks, rerun the analysis on that. This folder is a stand-in.

## Reproduce

```sh
npx tsx src/eval/borrow-answers.ts cache/exports/pastis cache/exports/santina/2026-12-13T00-22-15-616Z cache/exports/santina/borrowed-from-pastis
npx tsx src/eval/real-variance.ts cache/exports/santina/borrowed-from-pastis    # analysis only, no calls
```

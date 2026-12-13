# How much real AI changes on its own (The Standard Grill, Meatpacking District)

The Standard Grill has no full audit yet, only three live checks on Dec 13 ([../../BATCHES.md](../../BATCHES.md)), each asking the same 10 questions once. Those checks weren't new answers. All three replayed the same cached answers, fetched on Dec 12 at 05:38 UTC for Pastis's audit (its run 0): the site only asks AI again when a check is marked fresh. They are one run, not three.

Its 10 questions are 10 of Pastis's 50, with the same ids and asked from the same spot (Meatpacking District, 1 km radius). Pastis's audit asked them three times on each of two days, and Google AI Mode answers the question and the place, not the business asking. So the answers are **borrowed from Pastis's export**, with no new calls, exactly as for [Santina](../../../santina/borrowed-from-pastis/variance/README.md):

- **Dec 12:** [../raw.json](../raw.json): 30 answers (10 questions × 3 runs), from [Pastis's audit](../../../pastis/raw.json).
- **Dec 13:** [raw-2026-12-13.json](raw-2026-12-13.json): 30 answers, from [Pastis's second day](../../../pastis/variance/raw-2026-12-13.json).

All answers are scored with The Standard Grill's own roster ([../businesses.json](../businesses.json), the Grill first). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | The Standard Grill named (per run, of 10) | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode, same day (Dec 12) | 30 | 1, 1, 1 | 39% | 49% | 39% |
| Google AI Mode, same day (Dec 13) | 30 | 0, 1, 1 | 36% | 47% | 36% |
| Google AI Mode, a day apart | 90 pairs | | 27% | 38% | 26% |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **The Grill is named for one question, and nearly always for it.** "Quick lunch spots in the Meatpacking District that take reservations" names it in 5 of 6 runs; none of the other 9 questions name it in any run. On Pastis's full 50 questions it's named for 6–8 per run ([Pastis's summary](../../../pastis/variance/summary.json)), so most of its mentions come from questions outside this 10-question check.
- **Its own count barely moves.** Between two runs its "named in k of 10" moved by 1 in 2 of the 3 Dec 13 pairs (the two that include the run without it), in 3 of the 9 pairs a day apart, and never on Dec 12. It never moved by 2.
- **The 10-question check has the same noise floor as Santina's, Pastis's and Quad's.** These are the same 60 answers as Santina's, scored with an almost identical roster, so the figures match Santina's. For each business named for at least 1 of the 10 in an average run (12 on each day, 16 across the two days), "named in k of 10" moves between two runs with nothing changed:

  | Run pairs | By 1+ | 2+ | 3+ |
  | --- | ---: | ---: | ---: |
  | Same day, Dec 12 | 45% | 6% | 0% |
  | Same day, Dec 13 | 67% | 22% | 6% |
  | A day apart | 65% | 17% | 2% |
  | *Pastis, 10 random of its 50* | *60–64%* | *16–21%* | *3–6%* |
  | *Quad, 10 random of its 50* | *53–66%* | *12–20%* | *2–4%* |

  For the Grill, a move from 1 to 3 or more of 10 would be likely real, and a drop to 0 would be within noise.

## Caveats

- **The sample is small.** Each day has 3 runs, so 3 same-day pairs per business and 9 pairs a day apart. Read the pooled numbers, not single businesses.
- **The roster is the Grill's.** It was built from the Grill's own live checks, so a business AI names that isn't in it isn't counted.
- **Replace this when the Grill gets real data.** Once the Grill has its own full audit, or fresh live checks on a later day, rerun the analysis on that. This folder is a stand-in.

## Reproduce

```sh
npx tsx src/eval/borrow-answers.ts cache/exports/pastis cache/exports/the_standard_grill/2026-12-13T00-26-11-031Z cache/exports/the_standard_grill/borrowed-from-pastis
npx tsx src/eval/real-variance.ts cache/exports/the_standard_grill/borrowed-from-pastis    # analysis only, no calls
```

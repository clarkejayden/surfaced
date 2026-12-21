# How much real AI changes on its own (Beat The Bomb Brooklyn, DUMBO)

Nothing was edited. Beat The Bomb Brooklyn's 10 live-check questions, from the same spot (DUMBO, Brooklyn, 1.5 km radius), asked three times on each day:

- **Dec 13:** [../raw.json](../raw.json).
  - Run 0 is the live check itself ([../../2026-12-13T00-35-20-188Z](../../2026-12-13T00-35-20-188Z/)), asked fresh at 00:35 UTC.
  - Runs 1 and 2 were asked at about 08:20 UTC by [src/eval/repeat-runs.ts](../../../../../src/eval/repeat-runs.ts), for 20 calls. The live check's answers were seeded into the answer cache as run 0, so only those 20 were new calls.
- **Dec 14:** Google AI Mode again ([raw-2026-12-14.json](raw-2026-12-14.json)), at about 08:25 UTC: 30 answers, 0 errors, about $0.07 of String credit.

No other audit asks these Brooklyn questions, so unlike [Santina](../../../santina/borrowed-from-pastis/variance/README.md) and [The Standard Grill](../../../the_standard_grill/borrowed-from-pastis/variance/README.md) there were no answers to borrow.

All answers are scored with the live check's roster ([../businesses.json](../businesses.json), Beat The Bomb first). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | Beat The Bomb named (per run, of 10) | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode, same day (Dec 13) | 30 | 4, 5, 5 | 28% | 41% | 30% |
| Google AI Mode, same day (Dec 14) | 30 | 6, 4, 4 | 27% | 45% | 32% |
| Google AI Mode, a day apart | 90 pairs | | 30% | 43% | 28% |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **Beat The Bomb's share didn't move.** It was named for 14 of 30 answers on each day (47%). Per run its count went 4, 5, 5, then 6, 4, 4, so between two runs it moved by at most 2. It's still the most-named business with Shipwrecked (43% then 53%).
- **A day apart is as alike as the same day, as for Quad.** Two answers a day apart share 30% of their names, against 27–28% for two from the same day. For Pastis, a day added some drift (23% against 27–31%); here it didn't. A business's share of answers moved by at most 13 points between the days: Escape Room NYC (Mission Escape Games) went from 7% to 20%, and The Randolph and Craftsman Ave each fell by 13. That's 2 against 6 of 30 answers, and 4 or 5 against 0 or 1.
- **The 10-question check is noisier here than in Manhattan.** For each business named for at least 1 of the 10 in an average run (10 on Dec 13, 9 on Dec 14, 12 across the two days), "named in k of 10" moves between two runs with nothing changed:

  | Run pairs | By 1+ | 2+ | 3+ |
  | --- | ---: | ---: | ---: |
  | Same day, Dec 13 | 80% | 23% | 10% |
  | Same day, Dec 14 | 81% | 44% | 11% |
  | A day apart | 75% | 28% | 6% |
  | *Pastis, 10 random of its 50* | *60–64%* | *16–21%* | *3–6%* |
  | *Quad, 10 random of its 50* | *53–66%* | *12–20%* | *2–4%* |

  The biggest swings again come from Shipwrecked (7, 4, 5 on Dec 14), Area 53 (5, 3, 2) and The Drunken Laboratory (5, 3, 1). Moves of 2 are common here and 3 isn't rare. **For Beat The Bomb, only a move of 3 or more out of 10 (to 2 or below, or 7 or above) would stand out**, and a sustained change over several checks is better evidence than one.

## Caveats

- **The sample is small.** Each day has 3 runs, so 3 same-day pairs per business and 9 pairs a day apart. Read the pooled numbers, not single businesses.
- **The roster is the live check's.** A business AI names that isn't in it isn't counted.

## Reproduce

```sh
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/repeat-runs.ts cache/exports/beat_the_bomb_brooklyn/2026-12-13T00-35-20-188Z cache/exports/beat_the_bomb_brooklyn/repeat-runs
npx tsx src/eval/real-variance.ts cache/exports/beat_the_bomb_brooklyn/repeat-runs            # analysis only, no calls
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/real-variance.ts cache/exports/beat_the_bomb_brooklyn/repeat-runs collect   # a further day
```

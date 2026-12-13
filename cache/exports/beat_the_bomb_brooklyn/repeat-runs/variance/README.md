# How much real AI changes on its own (Beat The Bomb Brooklyn, DUMBO)

Nothing was edited. Beat The Bomb Brooklyn's 10 live-check questions, from the same spot (DUMBO, Brooklyn, 1.5 km radius), asked three times on Dec 13:

- **Run 0:** the live check itself ([../../2026-12-13T00-35-20-188Z](../../2026-12-13T00-35-20-188Z/)), asked fresh at 00:35 UTC.
- **Runs 1 and 2:** asked again at about 08:20 UTC by [src/eval/repeat-runs.ts](../../../../../src/eval/repeat-runs.ts): 20 answers, 0 errors, about $0.05 of String credit. The live check's answers were seeded into the answer cache as run 0, so only these 20 were new calls.

No other audit asks these Brooklyn questions, so unlike [Santina](../../../santina/borrowed-from-pastis/variance/README.md) and [The Standard Grill](../../../the_standard_grill/borrowed-from-pastis/variance/README.md) there were no answers to borrow. This is one day only. A second day, added with `collect` from Dec 14, would show the change from day to day.

All answers are scored with the live check's roster ([../businesses.json](../businesses.json), Beat The Bomb first). Full numbers are in [summary.json](summary.json).

## Results

| | Answers | Beat The Bomb named (per run, of 10) | Names shared by two answers to one question* | Names named again** | Cited sites cited again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode, same day (Dec 13) | 30 | 4, 5, 5 | 28% | 41% | 30% |
| *Pastis, same day* | | | *27–31%* | *40–45%* | *37–41%* |
| *Quad, same day (AI Mode)* | | | *28–30%* | *40–46%* | *41–46%* |

\* Names both answers give, out of the names either gives.
\** Of the businesses one answer names, how many the other answer also names.

- **Beat The Bomb is named for about half the questions, steadily.** It's named for 4, 5 and 5 of the 10, and its count never moved by more than 1 between two runs. It's the most-named business here, tied with Shipwrecked (4, 5, 4).
- **Answers change between runs about as much as in Manhattan.** Two answers to one question share 28% of their names, in line with Pastis's and Quad's same-day figures. Cited sites repeat less often (30% against 37–46%).
- **The 8-hour gap doesn't show.** Runs 1 and 2, minutes apart, share 26% of names; run 0, eight hours earlier, shares 33% and 24% with them.
- **The 10-question check is a little noisier here.** For each business named for at least 1 of the 10 in an average run (10 businesses), "named in k of 10" moves between two runs with nothing changed:

  | Run pairs | By 1+ | 2+ | 3+ |
  | --- | ---: | ---: | ---: |
  | Same day, Dec 13 | 80% | 23% | 10% |
  | *Pastis, 10 random of its 50* | *60–64%* | *16–21%* | *3–6%* |
  | *Quad, 10 random of its 50* | *53–66%* | *12–20%* | *2–4%* |

  The 3+ moves come from two businesses: Area 53 (named for 3, then 6, then 3) and The Drunken Laboratory (5, 2, 3). For most businesses a move of 3 or more out of 10 is still likely real, but here it isn't proof. For Beat The Bomb itself, which only moved by 1, a drop to 2 or below, or a rise to 7 or more, would stand out.

## Caveats

- **The sample is small.** There are 3 runs, so 3 pairs per business, and no second day yet. Read the pooled numbers, not single businesses.
- **The roster is the live check's.** A business AI names that isn't in it isn't counted.

## Reproduce

```sh
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/repeat-runs.ts cache/exports/beat_the_bomb_brooklyn/2026-12-13T00-35-20-188Z cache/exports/beat_the_bomb_brooklyn/repeat-runs
npx tsx src/eval/real-variance.ts cache/exports/beat_the_bomb_brooklyn/repeat-runs            # analysis only, no calls
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/real-variance.ts cache/exports/beat_the_bomb_brooklyn/repeat-runs collect   # from Dec 14: a second day, 30 calls
```

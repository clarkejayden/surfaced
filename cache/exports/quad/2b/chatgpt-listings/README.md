# Quad listing test on ChatGPT's own pages

ChatGPT's own searches for Quad's 50 questions return no Reddit or Quora pages (see [../chatgpt-lane](../chatgpt-lane/README.md)), so the off-site test's +56.9 doesn't reach ChatGPT. This test adds a Quad listing to the kinds of pages ChatGPT's searches *do* return and that Quad could realistically get onto. It then measures how often the simulated ChatGPT names Quad.

## Channels

| Plan | What is added | Pages | Copies | Questions reached (held back) |
|---|---|---:|---:|---:|
| `council` | One-line listing on the Student Council's group-resources page and ESC's student-life pages | 4 | 73 | 27/50 (8/20) |
| `directory` | The same line on the ABC, IGB and SGB lists of recognized groups. Realistic only if Quad becomes a recognized student group. | 4 | 168 | 38/50 (15/20) |
| `club` | "We also post our events on Quad (joinquad.ai)…" on the sites of clubs that use Quad | 14 | 58 | 16/50 (5/20) |
| `guide` | A listing in the Her Campus "how to find clubs & events" guide | 1 | 12 | 8/50 (3/20) |
| `student_run` | `council` + `club` + `guide` | 19 | 143 | 35/50 (12/20) |
| `with_directories` | `student_run` + `directory` | 23 | 311 | 44/50 (18/20) |
| `with_official` | `with_directories` + Columbia's official guides (news.columbia.edu, University Life, GS, SPS, CBS) | 35 | 503 | 46/50 (19/20) |

Left out:
- Wat2Do and LionHub, which are rival platforms.
- App stores, since Quad has no app.
- The University Life homepage.

Method (same as the off-site test):
- One line goes in at the paragraph break nearest the middle of the page, and the page is cut to 2,500 characters.
- Default simulator instructions, 3 source orders, seed 19.
- 30 tuning questions pick the best plan; it is then measured on the 20 held back.
- A neutral tip naming no business goes on the same pages, as a control.

## Results

Tuning questions (`summary.json`):

| Plan | Lift (points) | 95% range |
|---|---:|---|
| council | +41.0 | 24.7 to 58.6 |
| directory | +39.0 | 23.5 to 55.6 |
| club | +13.9 | 2.9 to 27.3 |
| guide | +9.9 | 1.4 to 21.3 |
| student_run | +42.7 | 26.5 to 59.5 |
| with_directories | +55.1 | 36.6 to 73.2 |
| with_official | +55.4 | 37.7 to 73.0 |

Held-back questions:

| Plan | Lift (points) | 95% range | Neutral line, same pages | Answers naming Quad (declines count as not named) |
|---|---:|---|---|---|
| with_official (tournament winner) | **+58.2** | 39.6 to 77.2 | +0.0 | 0 → 32 of 60 |
| student_run (`measure-student_run.json`) | **+44.2** | 24.5 to 64.7 | +0.0 | 0 → 23 of 60 |
| council only (`measure-council.json`) | **+31.4** | 12.5 to 52.0 | +0.0 | 0 → 16 of 60 |

The tournament verdict for the winner was "real", with no warnings. The `--measure` runs show each plan's own held-back lift against the neutral line on that plan's pages.

## What it means
- **On ChatGPT's own pages, the council resource pages do most of the work.** On the held-back questions, two listings (the Student Council's group-resources page and ESC's student-life page) give +31 points. Adding the club sites and Her Campus brings it to +44.
- **The recognized-group lists add about another +12 points** on tuning (+42.7 to +55.1). That only applies if Quad is a recognized student group.
- **Columbia's official guides add nothing measurable** on top of the rest (+55.1 to +55.4). They're not worth chasing first.
- **Order of requests:** the Student Council and ESC first, then partner clubs and Her Campus. Becoming a recognized group is worth asking about.

## Caveats
- **Simulator only.** On ChatGPT's pages, the simulator agrees with real ChatGPT about half as well as two real runs agree with each other: 24% of names in common, against 45%.
- **No case where real AI names Quad.** The simulator has never been checked against one, so it may react more strongly to a listing than real ChatGPT does.
- **The real test** is the re-audit: `src/eval/reaudit.ts`, see `../../reaudit/README.md`.
- **Search is assumed fixed.** The test assumes a listing doesn't change which pages search returns.
- **Facts not public yet.** The listing text uses "free" and "application deadlines". The founder has signed them off (2026-12-13), but no public page states them yet.
- **First run.** `first-run-summary.json` is from before the council pages were split from the recognized-group lists: council +50.6 on tuning, and the same held-back +58.2 for the winner.

## Reproduce
```sh
NODE_USE_ENV_PROXY=1 OPENAI_API_KEY=... npx tsx src/eval/quad-chatgpt-listings.ts cache/raw/chatgpt-2b/frozen.json [--dry | --measure student_run]
```

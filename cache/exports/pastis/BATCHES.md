# Live audit batches: Pastis

Every live check the site ran, newest last, pulled by `npm run sync-audits`.
Each folder holds the shared export format (prompts.json, real.json,
businesses.json, raw.json with answer text and citations) plus batch.json.

| Batch | Engines | Mode | Runs | Answered | Named Pastis |
| --- | --- | --- | ---: | ---: | ---: |
| [2026-12-12 20:34 UTC](2026-12-12T20-34-02-646Z/) | Google AI Mode | fast | 1 | 10/10 | 1 |
| [2026-12-12 20:47 UTC](2026-12-12T20-47-37-760Z/) | Google AI Mode + ChatGPT | full | 3 | 168/300 | 31 |
| [2026-12-12 21:56 UTC](2026-12-12T21-56-41-647Z/) | Google AI Mode | fast | 1 | 10/10 | 1 |
| [2026-12-12 22:02 UTC](2026-12-12T22-02-00-045Z/) | Google AI Mode | fast | 1 | 10/10 | 2 |

Replayed batches: a check reuses answers it already has unless it asks fresh
(re-checks always do since #38; full audits since #43). These batches replayed
earlier answers, so they are not new measurements:
- 20:34 (quick check): all 10 Google AI Mode answers from 2026-12-12 05:38 UTC.
- 20:47 (full audit): all 150 Google AI Mode answers from 2026-12-12 05:38–05:41 UTC,
  the same answers as the original export in this folder; only the 18 ChatGPT
  answers were new (the other 132 ChatGPT calls failed with HTTP 403).
- 21:56 (re-check): see below.

Note: the 21:56 batch was a re-check made before the fix in #38, so it replayed
cached answers (all fetched 2026-12-12 05:38 UTC) instead of asking AI again.
The 22:02 batch is the first fresh re-check (answers fetched 22:01 UTC).

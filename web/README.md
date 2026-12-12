# web/

Owner dashboard (Kian, UI/UX). Framework not chosen yet; this folder is a placeholder
so the repo layout is clear.

What the backend gives the UI today:
- `POST /api/runs {"business": "..."}` returns `{run_id}`.
- WebSocket `/api/runs/<run_id>/events` streams `ProgressEvent`s (see `src/shared/types.ts`),
  replaying earlier events first, for the live onboarding feed.
- `scoreVisibility()` in `src/scoring/score.ts` returns the headline (`headline_text`,
  e.g. "Named in 9 of 60 answers (15.0%)"), the metrics behind it, per-engine results
  and the ranked list of businesses named.

# Quad re-audit

Run this once the disclosed posts and listings have been live for a few days, so the engines have had time to see them.

```sh
NODE_USE_ENV_PROXY=1 STRING_API_KEY=... OPENAI_API_KEY=... \
  npx tsx src/eval/reaudit.ts cache/exports/quad collect --label "posts and listings live"
```

It asks all 50 questions 3 times on Google AI Mode and ChatGPT, from the audit's spot. That's 300 answers: about $0.36 of String for AI Mode, plus the OpenAI calls. The answers are saved as `raw-<date>.json` here. The report is printed and saved as `summary-<date>.json`. To re-read a saved re-audit without new calls:

```sh
npx tsx src/eval/reaudit.ts cache/exports/quad --after cache/exports/quad/reaudit/raw-<date>.json
```

## What it compares
- **Before:** every earlier unedited answer. That's the Dec 12 audit (both engines) and the Dec 13 repeat (AI Mode).
- **After:** the newest re-audit.
- **Verdict per engine:** "gain" only if all of these hold:
  - the 95% range for the change (resampling questions) excludes zero;
  - the change is at least 5 points;
  - it is larger than the drift between the two unedited days.

  Otherwise it's "normal variation".
- **Caveat on the 5-point minimum:** it was set on the same Dec 12 to Dec 13 data. With it, 0 of 44 businesses are flagged between those unedited days; without it, 2 were, at 3 to 4 points.
- **What else it prints:**
  - answers naming Quad, per day;
  - questions where most answers name Quad (the dashboard's re-check rule), and which ones changed;
  - answers citing joinquad.ai;
  - the other businesses that moved most.

## Reading it for Quad
Quad was named in 0 of 450 earlier answers, so any answer naming Quad is worth reading, even when the verdict says normal variation. A gain on ChatGPT would point to the listings on Columbia's student-group pages and club sites. A gain on AI Mode would point to the Reddit, Quora and directory posts.

A dry check, treating the unedited Dec 13 repeat as if it were a re-audit, reads "normal variation" with Quad at 0 → 0, as it should.

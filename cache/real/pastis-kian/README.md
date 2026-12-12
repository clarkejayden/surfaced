# Pastis calibration and handoff

**Revised visibility baseline.** The [fresh 45-answer handoff](../pastis-organic/README.md) has the Google and simulator records and the matched-prompt comparison.

The compact rehearsal overpredicts Pastis. On 18 matched held-out prompts, Google named it in 14 of 54 answers (25.9%). Claude Haiku named it in 43 of 49 scored answers (87.8%), a gap of +61.8 percentage points. The correlation across business mention rates was 0.650. This configuration is suitable for integration checks. Its lift estimates are too biased for a business-facing ranking claim.

[Kian’s pinned real audit](https://github.com/clarkejayden/surfaced/tree/8c736dd5c0ed96178b1b418fe5a1cb589330f863/cache/exports/pastis) · [Full calibration results](heldout-result.json) · [Jayden’s factual-answer and edit bundle](../pastis-meatpacking/README.md)

## Reproduce offline

Use a clone with the audit commit available. If the clone lacks it, fetch the branch with `git fetch origin claude/quirky-pasteur-p8muye`. From the repo root after installing dependencies, run:

```sh
node --import tsx cache/real/pastis-kian/prepare.mjs
CACHE_ONLY=1 SIMULATOR_CACHE_DIR=cache/raw/pastis-kian/replay-cache \
  node --import tsx src/simulator/cli.ts calibrate cache/raw/pastis-kian/calibrate-holdout.json
```

The preparation step reconstructs the real text-only rows from the pinned audit and restores 54 cached generations into an isolated replay directory. No engine credentials are needed. The replay reproduced all target, competitor and coverage metrics. A missing-context record gets a fresh creation timestamp.

## What was compared

- Kian supplied 50 prompts with three same-day runs each. All 150 returned Google AI Mode answers. The raw export has 1,015 citation entries with titles and URLs and zero quoted snippet fields. The separate handoff links to independently captured source passages where available.
- Across all 150 answers, 19 mention Pastis in the text. Three additional answers have a standalone Pastis place card. A fourth has a combined “Pastis & Serafina Meatpacking” card. Kian’s exported count including all four is 23. The comparison uses the same text matcher on both sides and excludes two obvious combined venue IDs from the registry.
- For each prompt the rehearsal includes the Pastis homepage and the short frozen passages from its source library whose URLs actually occur in that prompt’s Google citations. A prompt with no matching competitive source is marked as missing context. This projects the audit onto a small, existing source collection. It gives the owner more evidence than most competitors.
- Across the 20 held-out prompts, Google returned 60 scored answers. Two prompts lacked competitive source coverage, leaving 18 matched prompts and 54 Google answers. Of 60 requested Haiku rows, six lacked a context, five had no recommendation, and 49 scored. A single invalid passage citation was retried once. The first run had 42 mentions in 48 scored answers. Successful calls were reused.
- Across those same 18 prompts, the three separate Google runs named Pastis 3, 6 and 5 times. Their business-level correlations ranged from 0.314 to 0.498. These are same-day runs, with no independently collected later batch. [Same-day comparisons](same-day-repeats.json)

The Google-target adapter and paired simulation interface are available for development. Pastis is a public rehearsal business. Its owner has yet to confirm the facts, and no change has been published to its site.

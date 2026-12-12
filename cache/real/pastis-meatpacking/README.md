# Pastis Meatpacking handoff for 2b

**Revised visibility baseline.** The [fresh 45-answer handoff](../pastis-organic/README.md) has the Google and simulator records and the matched-prompt comparison.

**Team baseline.** Use [Kian’s 150-answer comparison](../pastis-kian/README.md) for visibility calibration. This folder contains a separately collected ten-prompt rehearsal and the nine factual and identity answers for 2b. Keep the runs separate.

## Start here

- Use [prompts.json](prompts.json), [businesses.json](businesses.json), and [frozen.json](frozen.json) as the inputs to 2a's `createSimulator({ businesses })` and Jayden's `runFixTournament`. The target is the first business, `pastis`. The editable home snapshot is `pastis-home`. Use `withEditedSnapshot` for a new candidate and Jayden's `footerControl` for a negative control. Both splits are populated.
- Use [real-text-mentions.json](real-text-mentions.json) for simulator pairing. It uses Kian's name matcher on answer text. [real.json](real.json) uses Kian's audit ordering, which appends names found only in place cards. [raw.json](raw.json) preserves the captured answer Markdown with highlights removed and records place cards separately from citations. The 31-business registry includes Pastis and observed venues with specific names or aliases. Wild stays in the source fixtures and place cards. Its bare name would match the unrelated phrase “wild mushroom.”
- Load [accuracy-answers.json](accuracy-answers.json) as Jayden's `AccuracyAnswer[]`. Join [accuracy-citations.json](accuracy-citations.json) by question ID, engine and run. Join [facts-draft.json](facts-draft.json) with [facts-evidence.json](facts-evidence.json) to populate the review screen. `identity` is the control. The remaining eight questions await a confirmed fact sheet before scoring.

From the repository root with dependencies installed, this smoke test runs offline.

```sh
node --import tsx src/simulator/cli.ts demo
```

For a separately authorized provider run, load the local Anthropic credentials per `.env.example`. The plans use three source orders, seed 19, and the Google AI Mode target with 2a's configured simulator. From the repository root, run the following once the provider is available.

```sh
dir=cache/real/pastis-meatpacking
node --import tsx src/simulator/cli.ts calibrate "$dir/calibrate-tuning.json"
node --import tsx src/simulator/cli.ts calibrate "$dir/calibrate-holdout.json"
node --import tsx src/simulator/cli.ts run "$dir/simulate-footer-control.json"
```

The plans carry no independent real repeat. `CACHE_ONLY=1` requires a simulator cache from a prior run of the same plan inputs. The [prepare manifest](prepare-manifest.json) is for a separately authorized full-source refresh via String. Run `SURFACED_STRING_MCP=1 node --import tsx src/simulator/cli.ts prepare "$dir/prepare-manifest.json" > /tmp/pastis-full-frozen.json` and review coverage before use. Keep full captures private.

## Observations and evidence

| Captured batch | Coverage | Source records |
| --- | --- | --- |
| Visibility | 10 of 10 answered, 6 tuning and 4 holdout | 59 URLs in source entries, including 27 directions links, and 27 place cards |
| Accuracy | 9 of 9 answered, 8 facts and 1 identity control | 11 URLs in source entries and 9 short passages checked on fetched pages |

These are Google AI Mode observations from one run per question, anchored at 40.7406, −74.008 with a 1,000 m radius in Meatpacking, New York. Request timestamps span 05:44:18–05:44:48 UTC on December 12, 2026. [evidence-counts.json](evidence-counts.json) records Pastis at 0 of 10 mentions under either rule and 0 of 10 own-domain citations in this sample. There are 34 tracked mentions with cards and 28 in text, with card-only additions in two answers.

All 43 distinct String redirects resolved. The 70 source entries have public URLs, and the captured sources supplied zero quoted snippets. All 27 place-card URL fields were absent. The late-drinks visibility answer and the phone accuracy answer supplied zero citations. The nine checked accuracy passages include seven from the same cited URL and two from the supplemental homepage. The address, identity, and hours traces tie directly to the cited first-party homepage. The homepage links to the exact Resy destination cited for reservations. The Resy capture supplied no venue passage. Accessibility remains unresolved, including the different street address in that answer. Typical main-course price and phone booking also need confirmation. The draft has no `confirmed_at`.

The 18-snapshot freeze uses dated public excerpts. [freeze-provenance.json](freeze-provenance.json) maps 17 cited-page placements across nine prompts. Pastis's homepage appears in all 10 contexts as target context. The quiet group-dinner context uses the cited Felice page because the cited Lavaux Resy read supplied an app shell. The uncited late-drinks answer names Brass Monkey, so its context includes two supplemental pages from that venue. Its linked hours page lists 3 a.m. Friday and Saturday against the engine's 4 a.m. This is a compact integration rehearsal with deliberately limited retrieval and no real-repeat variability estimate.

## 2b scope

Jayden can wire the evidence view, draft review, source tracing, paired runner, and negative control now. The excerpt set includes no qualifying competitor FAQ or editorial best-of snapshot for the existing FAQ-removal and list-placement experiments. The Pastis homepage already lists hours. Owner confirmation and the unresolved fields are required before using `labelAnswer`, publishing fact-checked rewrites, or presenting a Pastis accuracy result. Pastis is a public-data example with no verified owner participation. Simulation and lift checks used mocked generation. Owner review is pending.

Offline validation covered the 19 records and their dates and joins, the 10 frozen contexts, Kian's place-inclusive and text-only counts, Kian's cited paragraph trace, Jayden's draft and confirmation gate, and a private-data scan. The CLI accepted both split plans and all 30 footer-control pairs using a mocked provider. Jayden's tournament integration also passed with mocked generation. TypeScript, the 35 worktree tests, 12 Kian pipeline and scoring tests, and 10 Jayden accuracy tests passed.

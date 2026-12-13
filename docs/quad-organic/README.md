# Quad ordinary visibility comparison

On the 212 slots scorable in all three arms, the real audit named Quad **0** times. The fixed homepage-included simulator recommended Quad **111** times. The ordinary-search simulator recommended it **0** times. The same comparison on the 82 jointly scorable holdout slots was **0, 41, 0**. Ordinary retrieval removed the observed target false positives, but returned fewer scorable answers and reproduced the competitor panel less closely.

| Lane | Real named | Forced recommended | Ordinary recommended | Ordinary abstentions | Ordinary errors | Common scorable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Google AI Mode / Claude Haiku 5.5 | 0/150 | 66/147 | 0/124 | 23 | 3 | 121 |
| ChatGPT / GPT-6.1 Terra | 0/150 | 75/147 | 0/91 | 59 | 0 | 91 |
| Both | 0/300 | 141/294 | 0/215 | 82 | 3 | 212 |

All 300 ordinary reader slots were attempted. The three errors were Haiku validation failures, two for unsupported selections and one for an unknown passage or business. Both providers returned 150 model responses. Haiku reported 850,607 input and 103,014 output tokens. Terra reported 301,642 input and 27,984 output tokens. Empty recommendations are abstentions. Only `ok` answers enter mention rates.

## Retrieval and exposure

The signed-in project String connection returned **150 scheduled ordinary Google captures**, one for each of 50 distinct approved unbranded questions and three original run indices. There was one additional first-question diagnostic search during redirect troubleshooting. A second-question diagnostic response was retained as its scheduled slot. The completed-search count is 151 including that extra receipt. Provider billing and internal cache hits were unavailable.

Search received the exact question and Columbia University, New York, NY, at 40.8075, −73.9626 with a 1,000 m radius. The request arguments contained only the query and geography. Each observation has its own key over batch, prompt ID, question, geography and repeat index. Both models read the same observation. Ordinary Google is a shared proxy for the two engines’ hidden retrieval. The three revisits are observed calls, with unknown statistical independence. Ranked observations were captured between 00:46:01 and 00:51:52 UTC on December 13, 2026, after the December 12 UTC audit.

- The collector keeps the first eight organic ranks and first three local cards. It resolves public destinations and deduplicates organic URLs within a slot. It reads the first three organic ranks with the same policy for every business. Page text is capped at 2,500 characters, search snippets at 750 and local cards at 2,500. Source order is shuffled with seed 19, prompt ID and run index, as in the fixed comparator.
- All 150 observations had usable evidence and every selected destination resolved. They supplied 1,184 organic placements and 90 local cards across 391 distinct URLs. Every one of the 450 top-three page placements was attempted or reused by URL. Of 188 distinct reads, 167 had usable text, 18 were unreadable, two returned HTTP 404 and one was unavailable. This yielded 404 placements with page bodies and 46 top-three placements using snippets alone. A public login form passed the text filter at one URL and appeared in eight placements. Its original text was kept under the same rule. No post-run exclusion was applied.
- Fourteen questions had identical ranked destination sequences in all three searches, 23 produced two sequences and 13 produced three. Fifteen had identical destination sets regardless of rank. The freeze preserves each slot separately, even when upstream replies agree. Private caches deduplicate page reads in flight and retain wrapper metadata for offline replay. During collection, up to three additional concurrent first-hop metadata checks warmed the same relay cache using the existing String resolver and an HTTP/2 transport.
- The target homepage, equivalent homepage URLs and other owner-domain paths each appeared in **0/150** observations. The verified roots were `joinquad.ai`, `www.joinquad.ai` and `join-quad.com`, over HTTP and HTTPS. The five alternatives redirected to `https://joinquad.ai/`, which returned 200. The registry’s domain-level test also covered subdomains and paths. Two third-party placements contained the literal name “Quad.” Both were the same admissions-consulting article from Quad Education Group. Neither supported the student events product. There were zero target-specific third-party exposures.
- The real panel contains no confirmed target positives, and the search panel contains no retrieved Quad homepage or true third-party Quad mention. These strata have no empirical recall or exposed edit-effect estimate. A fixture exercises a genuine third-party recommendation without an owner page, a campus lawn, an unrelated quoted name, another owner path, and a changed homepage. On the actual Quad freeze, the paired FAQ plan reused **all 300 outcomes** and had zero lift on 215 scorable pairs.

## Detection and competitor checks

The reference is Kian’s existing export of 300 real answer records with its canonical registry and labels. Rechecking the prose and place cards found one plausible literal in real prose, a reference to the main campus quad, and none in the cards. Google AI Mode’s underlying model was unrecorded. The historical ChatGPT audit requested Terra with live search. No new real audit was run.

Both simulated arms use the same selected-name rule. Each recommendation names a business and cites a frozen source with a validated excerpt. The shared matcher handles names, aliases and contextual exclusions. A bare ambiguous label or a corresponding page title can be corroborated by the business’s own citation **or by a contextual identity match in the actual cited third-party text**. An incidental name in the quoted passage cannot create a recommendation for a different selected label. The source ID and label for each choice are in the run ledger. The old [PR #54](https://github.com/clarkejayden/surfaced/pull/54) text matcher recorded 37/294, missing 104 of the 141 explicit selections. The identical recommendation rule recovers 141/294 in the forced arm and 0/215 in the ordinary arm. Jayden’s newer owner-citation matcher remains available in the conditional edit workflow.

The fixed comparator is `2204a5020f6538bd22c017a9135e354bda462c61`. Its contexts always included the archived 9,121-character homepage and short external summaries selected from real citations, pooled across each engine’s three audit repeats. Ordinary retrieval changes source selection, capture time, body and snippet lengths, local cards and cross-engine sharing. Reader factories, engine lanes, registry, seed, prompt splits and scorable-status definition were held fixed. The observed difference cannot isolate the effect of removing the homepage alone. Slot indices align the comparison and do not pair the audit and simulation as a shared random draw.

| Stable competitor | Real prose / 212 | Forced prose / 212 | Ordinary prose / 212 | Ordinary evidence / 150 searches |
| --- | ---: | ---: | ---: | ---: |
| LionHub | 70 | 70 | 23 | 31 |
| Wat2Do | 18 | 19 | 11 | 11 |
| LionLink | 17 | 0 | 1 | 1 |
| Columbia Business School | 45 | 27 | 12 | 32 |
| University Life | 37 | 24 | 9 | 36 |
| Columbia Financial Investment Group | 27 | 8 | 20 | 15 |
| Columbia Undergraduate Consulting Club | 23 | 48 | 0 | 0 |

The fixed 12-entity panel uses the same prose aliases for all three arms. Mean absolute mention-rate error across its members was **5.42 percentage points forced and 9.32 ordinary** on common slots. The holdout figures were 5.49 and 8.94 points. Ordinary output had 0/130 target recommendations on tuning and 0/85 on holdout. Full competitor, split, intent, failure and exposure counts are in the [summary](summary.json).

## Use and verify

For an ordinary prediction, copy the [plan](ordinary.json), point it to the business’s approved questions and registry, and set geography, capture batch and model credentials. From the repository root:

```sh
SURFACED_STRING_MCP=1 npm run --silent simulator -- predict docs/quad-organic/ordinary.json
```

For separate capture, freeze, forecast and paired edits, use:

```sh
work=cache/raw/organic-quad
mkdir -p "$work"
umask 077
SURFACED_STRING_MCP=1 npm run --silent simulator -- capture-organic docs/quad-organic/capture.json > "$work/captures.json"
npm run --silent simulator -- prepare-organic docs/quad-organic/prepare.json > "$work/frozen.json"
npm run --silent simulator -- predict docs/quad-organic/predict.json > "$work/prediction.json"
npm run --silent simulator -- run docs/quad-organic/edit.json > "$work/edit-result.json"
```

The CLI writes the full result and returns a failure exit status when any reader slot errors. With a frozen set the paired command changes only a matching fetched page body. The same-domain calendar and snippet-only copies keep their original evidence. Jayden’s homepage-included edit test and tournament use the [existing 2b handoff](../../cache/exports/quad/2a/README.md).

From a fresh checkout of this branch with Node 24:

```sh
git fetch origin codex/quad-baseline-run
npm ci
shasum -a 256 -c docs/quad-organic/SHA256SUMS
node --import tsx docs/quad-organic/verify.mjs
npm test
npm run typecheck
node cache/exports/quad/2a/build-frozen.mjs --check
node --import tsx cache/exports/quad/2a/handoff.ts smoke
```

The public verification joins every question, engine and run to the immutable comparator and audit. It checks order seeds, source membership, citation identities, target recommendation labels, published source-match flags and all aggregates. The [150 observations](observations.json) record public destinations, original ranks, availability, body hashes, domain versus exact homepage and external evidence matches. The [300 run receipts](runs.json) record model-request and response hashes, ordered source IDs, recommendation labels and all three outcomes. Real citation URLs and place cards can be traced via the same tuple in the existing audit export. The forced source IDs refer to the historical handoff. The [private file hashes](private-hashes.json) bind the omitted source text and reader checkpoints.

To reproduce the instrumented model run with your own fresh capture, provide the normal project provider credentials and use a new private working directory or checkout for a new measurement. Run `node --import tsx docs/quad-organic/readers.ts google_ai_mode` and `node --import tsx docs/quad-organic/readers.ts chatgpt` after freezing. These wrappers use the production simulator and model factories and save exact provider bodies without auth headers. Local study verification replayed all 300 outgoing request bodies byte for byte and reproduced their validated outcomes, including the three rejected responses. With the private files, run `node --import tsx docs/quad-organic/replay.ts`. The normal cache-only CLI reproduced all 297 cacheable results. It reports a cache miss for each rejected generation. Rebuilding the public receipts also needs the private #54 live rows: run `node --import tsx docs/quad-organic/collect.ts "$old_work"`, then `node --import tsx docs/quad-organic/verify.mjs --write`. A fresh signed-in search can return different pages.

Verification on this branch passed 183 tests, both TypeScript projects, a Vite production build and both 2b tournament smoke lanes. A headless Chromium check on the running sample dashboard verified its homepage-included button and the visible scope explanation under “How we count.”

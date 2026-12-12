# Exploratory cross-query publisher passages

The locked discovery experiment's initial independent-expansion rule added no sources. This separate third arm asks whether descriptive passages from already cached independent publisher pages change Haiku's unchanged-site predictions. The original primary TOST and its two arms remain intact. This arm's [protocol](protocol.md) was committed at `d59f1e2` before access to the new Google labels. Its treatment and predictions were sealed separately. See the [receipt](receipt.json) for UTC times, model usage and content hashes. Source bodies, exact questions in transit, provider IDs and answer bodies remain in the private archives and ignored experiment cache.

## Retrieval and generation

The corpus had 173 planned captures across the two pinned ordinary archives. Seventy-two pages met the HTTP status, public URL, host and content checks. The dictionary contained 127 distinct normalized local-card names. The rule found ten descriptor-bearing passage candidates before applying each question's baseline deduplication and ranking. Exactly five questions gained a new source. Each gained one passage, with no same-URL extensions on the actual cohort. Four passages came from discovery captures and one from the earlier validation ordinary archive. One of the five came from a same-intent origin. The algorithm and frozen-input wire verification both replay offline.

The provider completed 15 new Haiku 5.5 requests, with 110,955 input tokens and 11,183 output tokens, no cache creation or cache reads, and no retries. The other 75 slots replayed the discovery owner's sealed baseline responses. Their serialized POST hashes and successful responses were verified. Billing was unavailable in the provider responses. No other provider or new search or publisher retrieval was used. The baseline's and treatment's new generations occupy separate provider windows.

After the prediction seal and before reference scoring, a review of the five selections found three association errors. One described a steakhouse while the recognized local-card venue in the same sentence referred to a different business. One treated a common verb as a restaurant name. One interpreted a figurative room description as a venue name. The other two passages addressed one descriptor each, with no direct support for the full original constraints. The model received the selected publisher wording, and the card-to-passage associations were kept in the private provenance. These errors are part of the frozen result. The original source matcher found the same 15 question–venue pairs in both arms, including one Pastis pair. This textual coverage measure can also count ambiguous mentions.

## Replay

Run from the repository root. The keyless score uses only the derivative [labels](labels.json), the receipt, the original fixed prior and the discovery owner's public manifest and labels. Set the path argument to that public packet if it is in a different worktree. It verifies the original observation and source hashes and the same sealed baseline. Positional derivative labels avoid duplicating the original prompt IDs.

```sh
python3 -B cache/real/pastis-passage-discovery/score.py /path/to/pastis-discovery-validation
```

The three private replay commands below require the ignored sealed archives at the paths in `common.ts`. `export.ts` creates the public derivative packet once and refuses to overwrite it. The tests cover headings, navigation, mention boundaries, duplicate evidence, same-intent priority, distinct publishers, the selection cap and same-URL extension at the original source index.

```sh
node --import tsx --test cache/real/pastis-passage-discovery/extract.test.ts
node --import tsx cache/real/pastis-passage-discovery/freeze.ts replay
node --import tsx cache/real/pastis-passage-discovery/predict.ts replay
```

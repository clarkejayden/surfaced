# Fresh Pastis local discovery validation

This experiment compares the existing #35 simulator retrieval with a geographically pinned, ordinary-search supplement on 30 fresh questions. The questions balance date night, cheap eats, group dinner, quick lunch and drinks around the Meatpacking District. The [preregistered protocol](protocol.md), [exact questions](prompts.json) and [10 broad queries](intent-queries.json) were committed at `968be5b` before live collection. The [overlap check](freshness.json) covers the tracked prompt archives, including the #39 recheck. A manual review looked for obvious paraphrases. Semantic independence remains a judgment call.

The supplement starts with actual place-card names returned on two ordinary searches per intent. It requires a qualifying ranked publisher snippet containing the name and a descriptor from the original question. It adds up to four distinct corroborated venues when at least two qualify. The original context stays in the same order in all three paired schedules. The experiment keeps the target and scoring registry outside supplemental selection and keeps Google AI Mode out of retrieval. Source recall measures whether available evidence names a venue. It does not verify a publisher's claim or a recommendation's factual accuracy.

## Replaying the experiment

From the repository root, run the Python standard-library scorer. It checks the observation and source-label hashes, uses the pinned historical observations from #35 and reads the 90 planned run pairs with explicit missingness. The public packet includes labels, source decisions and collection receipts. It excludes raw answer bodies, page text and authentication material.

```sh
python3 -B cache/real/pastis-discovery-validation/score.py
python3 -B cache/real/pastis-discovery-validation/check-freshness.py
```

With the original ignored private cache, the following commands rebuild evidence and provider requests without making any app calls. The evidence replay uses the saved ranked baseline plan and signed-link destination receipts. The Haiku replay reconstructs the actual provider POST bodies and uses their saved response envelopes, including byte-identical paired-slot reuse. The label export verifies the authenticated String response envelopes and Anthropic request receipts against the scored records.

```sh
node --import tsx cache/real/pastis-discovery-validation/evidence.ts replay
node --import tsx cache/real/pastis-discovery-validation/haiku.ts replay
node --import tsx cache/real/pastis-discovery-validation/labels.ts
```

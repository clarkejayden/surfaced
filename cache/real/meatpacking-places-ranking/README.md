# Does a web mention improve local candidate ranking?

We tested ten Meatpacking District discovery queries outside the earlier Places pilot, using two tuning questions in each of five intents. String returned both a Google web search and a separate Google Places search for every question. Kian’s thirty earlier Google AI Mode prose answers named 19 distinct question–venue pairs in the fixed eleven-venue panel. The other 91 pairs were absent in all three answers for their question.

| Candidate selection | Observed pairs covered, of 19 | Extra inclusions, of 91 | Precision in panel | Pastis positives covered, of 2 | Extra Pastis inclusions |
| --- | ---: | ---: | ---: | ---: | ---: |
| First five Places listings | 6 | 4 | 60% | 1 | 0 |
| First five after promoting names that also appear in an ordinary web title or snippet | 5 | 5 | 50% | 1 | 2 |
| All ten eligible Places listings | 6 | 9 | 40% | 1 | 2 |

The ranking rule changed membership in two of ten lists. For the quick-lunch query it promoted Pastis and displaced Serafina. The audit named Serafina and omitted Pastis. Including ranks six through ten added five extra panel inclusions and covered the same six observed pairs as ranks one through five. This batch offers no reason to promote a place solely because a web snippet mentions it. The four-question Terra pilot keeps Google's Places order and tests the added evidence directly with the answer generator.

This comparison measures candidate selection. The reference is Google AI Mode prose from an earlier collection window, and the candidate lists were collected later on the same day. A venue absent from three Google runs could still be a reasonable recommendation. The eleven-venue panel, same-location questions and exact name corroboration limit what this test can establish. No ChatGPT answers or edited websites were scored.

Reproduce the counts by running `node --import tsx cache/real/meatpacking-places-ranking/score.mjs` from the repository root. The scorer uses the committed query-specific candidates, the preregistered panel, and the original audit export. [Protocol](protocol.md) · [Candidate order and corroboration flags](candidates.json) · [Source audit](../../exports/pastis/README.md)

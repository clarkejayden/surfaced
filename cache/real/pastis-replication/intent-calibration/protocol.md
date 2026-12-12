# Calibrating Claude's unchanged-site mention probabilities

This retrospective experiment checks whether prior Google audits for the same kind of local search help estimate how often a venue will appear. The two dated datasets have been analyzed before. The rule below is fixed before scoring it on their answers.

Use the earlier 15 questions in `pastis-organic` to estimate a historical rate for each of the eleven preselected venues and five intents. Count a venue at most once per successful visible answer. For each venue and intent, take the mean of its previous per-question Google mention rates for that intent, adding the venue's overall historical rate as one extra question. That reduces the influence of any single question when there are just three per intent.

On the later 25 questions in `pastis-replication`, compare four forecasts on exactly the same scorable questions:

- Claude's fraction of successful frozen-evidence runs that name the venue.
- A fixed halfway blend of that fraction and the venue's historical rate for the question's intent.
- The historical intent rate on its own.
- An always-absent forecast of zero.

The primary outcome is mean Brier score across the fixed eleven venues and 25 questions. Average the squared error against actual Google yes/no outcomes, weighting each question and venue equally. Also report Pastis separately, error in each per-question mention rate, and the fraction of actual scheduled runs scored. Preserve abstentions as missing. Compare the blend with raw Claude and with the intent-only forecast using paired prompt-cluster bootstrap intervals, with 10,000 draws within intent and a fixed seed. No tuning, no test-label inputs, and no change to deployment. This quantifies baseline probability calibration only. A static historical rate can improve a forecast but has no mechanism for predicting the effect of a website edit.

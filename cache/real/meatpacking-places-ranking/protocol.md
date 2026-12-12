# Local listing ranking check

Use the third and fourth tuning queries in file order within each of the five intents in the original Pastis export. These ten query IDs were outside the earlier Places pilot. Keep the already inspected 25-question replication and the four Terra pilot questions out of this check.

For each unbranded question, collect ordinary Google results and a dedicated Google Places search via String together, using 40.7406, −74.008 and a 1,000 m radius. Keep up to eight ordinary titles/snippets and the top ten distinct named Places listings in provider order. Skip a question from the paired comparison if either request fails. Retain successful empty responses and show coverage.

Compare the first five Places candidates with five chosen from the same ten after moving candidates that are also named in any ordinary title or snippet to the front. Keep the relative Places order within each group. Match candidates before looking at the evaluation panel or audit answers. Keep duplicate local names at one candidate per normalized name; use the same name for corroboration in both halves of the search. The maximum candidate coverage is the entire top-ten list.

Use the existing eleven-venue evaluation panel. For these queries, collect textual mentions in any of three real Google AI Mode audit answers; exclude place cards, citations and URL text. Report covered positive prompt–venue pairs and extra inclusions, with the same output budget on both arms. Also report the Pastis-only result. This is a Google tuning diagnostic for an evidence-selection rule; it does not run a language model or measure ChatGPT accuracy.

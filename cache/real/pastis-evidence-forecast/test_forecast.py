"""Regression checks for feature isolation, missing labels and repeated-answer scoring."""
import unittest

from forecast import body_lines, hits, independent, named, normalized, slots
from score import discrimination, metrics


class ForecastTest(unittest.TestCase):
    def test_names_use_whole_tokens_and_ignore_destinations(self):
        aliases = tuple(map(normalized, ("SIMÒ PIZZA", "Estelle’s", "La Bonbonniere")))
        self.assertTrue(named("Simò Pizza, Estelle's, and La Bonbonnière", aliases))
        self.assertFalse(named("Estelle’side and a https://site.test/La-Bonbonniere destination.", aliases))
        self.assertFalse(named("See [SIMÒ PIZZA](https://example.test/menu).", aliases))
        self.assertFalse(independent("https://reservations.example.com/a", ["example.com"]))
        self.assertTrue(independent("https://notexample.com/a", ["example.com"]))

    def test_body_excludes_link_titles_navigation_code_and_truncation(self):
        good = "The reviewer enjoyed a slow afternoon lunch at Estelle's last weekend."
        title = "A long original headline about a charming weekend outing at Estelle's."
        lines = [
            title,
            "# A different long title about a charming weekend at Estelle's.",
            title,
            "* A long bulleted list entry praising the weekend meal at Estelle's.",
            "Privacy policy language describing this site and its partnership with Estelle's.",
            "~~~markdown",
            "Some sample code displays this long placeholder sentence about Estelle's.",
            "~~~",
            "A complete long passage that does not survive the frozen clipping at Estelle's.",
            "Come for the lively bar and choose [Estelle's](https://example.test/) for easy reservations.",
            good,
        ]
        frozen = [line for line in lines if "frozen clipping" not in line]
        frozen[-2] = frozen[-2].replace("[Estelle's](https://example.test/)", "Estelle's")
        prose = list(body_lines("\n".join(lines), "\n".join(frozen), title))
        self.assertEqual([line for line in prose if named(line, ("estelles",))], [good])
        self.assertEqual(len(prose), 2)

    def test_failures_are_not_negative_observations(self):
        labels = [{"status": "ok", "mentions": []}, {"status": "error", "mentions": []},
                  {"status": "no_answer", "mentions": []}]
        rows = [{"prompt": "q", "run": i, "baseline": label} for i, label in enumerate(labels)]
        self.assertEqual(hits(slots(rows, [{"id": "q"}], ("baseline",))["q"]["baseline"]), [set()])
        with self.assertRaises(AssertionError):
            slots(rows[:-1], [{"id": "q"}], ("baseline",))

    def test_bernoulli_brier_and_ties(self):
        probabilities = {m: [0.5] for m in ("candidate", "no_evidence", "fixed", "raw", "history")}
        score = metrics([{"p": probabilities, "rates": [0.5]}], [0])
        self.assertEqual(score["models"]["candidate"]["brier"], 0.25)
        self.assertEqual(score["models"]["candidate"]["mae_pp"], 0)
        self.assertEqual(score["paired_differences"]["brier"]["fixed"]["ci90"], [0, 0])
        self.assertEqual(discrimination([(True, .5), (False, .5)])["roc_auc"], .5)
        self.assertIsNone(discrimination([(False, .5)])["roc_auc"])


if __name__ == "__main__":
    unittest.main()

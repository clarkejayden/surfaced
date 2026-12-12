"""Focused checks for missingness, validation and the constrained fit."""
from fractions import Fraction as F
import unittest

from forecast import fit_weight, predictions
from score import history, slots_index


class ForecastTest(unittest.TestCase):
    def test_partial_runs_shrink_only_the_learned_forecast(self):
        self.assertEqual(predictions(F(1, 4), F(1, 2), 1, 1), {
            "raw": F(1), "fixed": F(5, 8), "learned": F(3, 8), "history": F(1, 4),
        })

    def test_abstention_keeps_history_separate(self):
        self.assertEqual(predictions(F(1, 4), F(1, 2), 0, 0), {
            "raw": None, "fixed": None, "learned": None, "history": F(1, 4),
        })

    def test_invalid_numbers_are_rejected(self):
        for args in ((float("nan"), 0, 0, 3), (0, -1, 1, 3), (0, 1, True, 1),
                     (0, 1, 1, 0), (0, 1, 2, 4)):
            with self.subTest(args=args), self.assertRaises(ValueError):
                predictions(*args)

    def test_unconstrained_fit_clipping_and_zero_denominator(self):
        self.assertEqual(fit_weight([(0, F(1, 6), 1, 1)])[0], F(1, 2))
        self.assertEqual(fit_weight([(0, 1, 1, 1)])[0], F(1))
        self.assertEqual(fit_weight([(F(1, 2), 1, 0, 1)])[0], F(0))
        self.assertEqual(fit_weight([(F(1, 3), 1, 1, 3), (0, 1, 0, 0)]), (0, 0, 0))

    def test_history_uses_remaining_counts_and_one_global_pseudo_question(self):
        def question(intent, mentions):
            return {"intent": intent, "google": (3, {"pastis": mentions})}
        others = [question("a", 3), question("b", 0), question("b", 0)]
        self.assertEqual(history(others, ("a", "b"), ["pastis"]),
                         {"a": {"pastis": F(2, 3)}, "b": {"pastis": F(1, 9)}})

    def test_baseline_key_does_not_select_broadened_arm(self):
        slots = [{"prompt": "test", "run": run, "google": {"status": "ok", "mentions": []},
                  "baseline": {"status": "no_answer", "mentions": []},
                  "candidate": {"status": "ok", "mentions": ["pastis"]}} for run in range(3)]
        self.assertEqual(slots_index({"test": "intent"}, slots, "baseline")["test", 0]["haiku"],
                         ("no_answer", set()))
        with self.assertRaises(ValueError):
            slots_index({"test": "intent"}, slots[:-1], "baseline")
        with self.assertRaises(ValueError):
            slots_index({"test": "intent"}, [*slots, slots[0]], "baseline")


if __name__ == "__main__":
    unittest.main()

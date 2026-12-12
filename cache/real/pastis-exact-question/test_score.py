import unittest
from score import detection, observed, spend_gate


class ScoreTest(unittest.TestCase):
    def test_missing_or_abstaining_model_is_excluded_from_both_denominators(self):
        self.assertIsNone(observed([None, {"status": "no_answer", "mentions": []}]))
        self.assertEqual(observed([{"status": "ok", "mentions": []}]), set())
        rows = [{"ref": {"venue"}, "b": set(), "a": {"venue"}}, {"ref": set(), "b": set(), "a": {"venue"}},
                {"ref": set(), "b": set(), "a": None}, {"ref": None, "b": set(), "a": {"venue"}}]
        actual = detection(rows, ["venue"], lambda r: r["b"], lambda r: r["a"])
        self.assertEqual((actual["positive"], actual["negative"], actual["gainedTP"], actual["gainedFP"]), (1, 1, 1, 1))

    def test_attribution_and_gross_new_false_inclusions_gate_progress(self):
        target = dict(positive=2, negative=4, baseTP=0, armTP=1, gainedTP=1, lostTP=0, gainedFP=0)
        panel = dict(target, baseTP=5, armTP=7, gainedTP=2, gainedFP=1)
        self.assertTrue(all(spend_gate(target, panel, 1, [target, target]).values()))
        self.assertFalse(all(spend_gate(target, panel, 0, [target, target]).values()))
        self.assertFalse(all(spend_gate(target, dict(panel, gainedFP=3, lostFP=3), 1, [target, target]).values()))


if __name__ == "__main__":
    unittest.main()

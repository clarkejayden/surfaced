import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "compare_grounding.py"
CAPTURE = HERE / "results.json"


def replay(path, *args):
    # -S leaves third-party site packages unavailable, including google-genai.
    return subprocess.run(
        [sys.executable, "-S", str(SCRIPT), "--replay", str(path), *map(str, args)],
        capture_output=True, text=True,
    )


class ReplayTests(unittest.TestCase):
    def replay_rows(self, *rows):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "capture.json"
            path.write_text(json.dumps(rows), encoding="utf-8")
            result = replay(path)
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)

    def test_six_captured_answers_reproduce_human_ranks_and_scores(self):
        raw = CAPTURE.read_bytes()
        result = replay(CAPTURE)
        self.assertEqual(result.returncode, 0, result.stderr)
        rows = json.loads(result.stdout)
        self.assertEqual(CAPTURE.read_bytes(), raw)
        self.assertEqual(len(rows), 6)
        for original, scored in zip(json.loads(raw), rows):
            for key, value in original.items():
                self.assertEqual(scored[key], value)
        self.assertEqual([r["recommendations"][:3] for r in rows], [
            ["LOS TACOS No. 1", "SIMÒ PIZZA", "Smacking Burger"],
            ["LOS TACOS No.1", "Smacking Burger", "Gotham Pizza"],
            ["Pastis", "RH Rooftop Restaurant", "Sirrah"],
            ["Pastis", "RH Rooftop Restaurant", "Sirrah"],
            ["Buddakan", "STK Steakhouse Downtown", "Pastis"],
            ["Mēdüzā Mediterrania", "Sirrah", "Buddakan"],
        ])
        self.assertEqual(rows[5]["recommendations"][3], "Pastis")
        self.assertEqual(rows[0]["recommendations"][3:7],
                         ["Chote Miya", "Eat Offbeat Shawarma & Co", "Kimbap Lab", "Yummy Stick"])
        self.assertEqual([r["overlap"]["top3_matches"] for r in rows], [2, 2, 3, 3, 0, 1])
        self.assertEqual([r["overlap"]["top3_slots"] for r in rows], [3] * 6)
        self.assertEqual([r["overlap"]["first_pick_match"] for r in rows],
                         [True, True, False, False, False, False])
        self.assertEqual(rows[0]["extraction"]["status"], "human_reviewed")
        self.assertTrue(all(r["extraction"]["status"] == "parsed" for r in rows[1:]))
        self.assertIn("11/18", result.stderr)
        self.assertIn("2/6", result.stderr)

    def test_same_answer_extracts_the_same_venues_with_disjoint_references_and_maps(self):
        text = """Try **Reference Cafe** if there is a wait elsewhere.

### 1. **Unlisted Bistro** — *Best Overall*
* **Address:** 3 Jane St
* **Vibe:** Quiet and casual
### 2. The Casual Pick: **Second Venue**
* **Location:** 17 Jane St
"""
        a, b = self.replay_rows(
            {"text": text, "real": ["Reference Cafe", "Unlisted Bistro"],
             "sources": [{"type": "maps", "title": "Reference Cafe"}]},
            {"text": text, "real": ["Another Place"],
             "sources": [{"type": "maps", "title": "Second Venue"}]},
        )
        self.assertEqual(a["recommendations"], ["Unlisted Bistro", "Second Venue"])
        self.assertEqual(a["recommendations"], b["recommendations"])
        self.assertEqual(a["overlap"]["top3_matches"], 1)
        self.assertEqual(b["overlap"]["top3_matches"], 0)
        self.assertEqual(a["overlap"]["top3_slots"], 3)

    def test_unsupported_and_ambiguous_rows_abstain(self):
        cases = [
            "I'd pick **Pastis**. Or stop by Sirrah.",
            "### 1. **Lively & Romantic**\n* **Pastis** or **Sirrah**, depending on price",
            "### 1. **Pastis** or **Sirrah**\n* **Address:** 52 Gansevoort St",
            "### 1. **Pastis**\n* **Address:** 52 Gansevoort St\n"
            "### 3. **Sirrah**\n* **Address:** 1 Little W 12th St",
            "### 1. **Pastis**\n* **Address:** 52 Gansevoort St\n"
            "### 2. **Some Other Options**\n* **Sirrah** or **Buddakan**",
            "### **Reservations**\n* **Book Early** *(for Saturday dinner)*",
            "### 1. **Market Food Stalls**\n* **Address:** 75 9th Ave\n"
            "  * **First Stall:** Tacos.\n  * **Second Stall:** Shawarma.",
            "### **Tacos**\n* **First Stall** (75 9th Ave)\n  * **Another Stall** (75 9th Ave)",
        ]
        rows = self.replay_rows(*({"text": text, "real": ["Pastis"]} for text in cases))
        for row in rows:
            with self.subTest(text=row["text"]):
                self.assertEqual(row["extraction"]["status"], "needs_review")
                self.assertTrue(row["extraction"]["reason"])
                self.assertEqual(row["recommendations"], [])
                self.assertEqual(row["overlap"]["top3_slots"], 0)
                self.assertIsNone(row["overlap"]["top3_matches"])
                self.assertEqual(row["overlap"]["first_pick_slots"], 0)
                self.assertIsNone(row["overlap"]["first_pick_match"])

    def test_aliases_deduplicate_before_ranking_and_match_only_reference_top_three(self):
        text = """### 1. **LOS TACOS No. 1**
* **Address:** 75 9th Ave
### 2. **Los Tacos No.1**
* **Address:** 75 9th Ave
### 3. **RH Rooftop**
* **Address:** 9 9th Ave
### 4. **Mēdüzā**
* **Address:** 657 Hudson St
### 5. **Pastis**
* **Address:** 52 Gansevoort St
"""
        (row,) = self.replay_rows({
            "text": text,
            "real": ["LOS TACOS No.1", "Los Tacos No. 1", "Sirrah",
                     "Mēdüzā Mediterrania New York", "RH Rooftop Restaurant at RH New York"],
        })
        self.assertEqual(row["recommendations"], ["LOS TACOS No. 1", "RH Rooftop", "Mēdüzā", "Pastis"])
        self.assertEqual(row["overlap"], {
            "top3_matches": 2, "top3_slots": 3, "first_pick_match": True, "first_pick_slots": 1,
        })

    def test_replay_output_cannot_overwrite_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "capture.json"
            path.write_bytes(CAPTURE.read_bytes())
            result = replay(path, "--out", path)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("already exists", result.stderr)
            self.assertEqual(path.read_bytes(), CAPTURE.read_bytes())

    def test_review_is_bound_to_exact_answer_text(self):
        row = json.loads(CAPTURE.read_bytes())[0]
        (scored,) = self.replay_rows({**row, "text": row["text"] + "\n"})
        self.assertEqual(scored["extraction"]["status"], "needs_review")
        self.assertEqual(scored["overlap"]["top3_slots"], 0)

    def test_replay_can_write_a_new_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "scored.json"
            result = replay(CAPTURE, "--out", path)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout, "")
            self.assertEqual(len(json.loads(path.read_bytes())), 6)


if __name__ == "__main__":
    unittest.main()

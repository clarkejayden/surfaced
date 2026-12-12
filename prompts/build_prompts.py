"""Expand grid.json into prompts.json.

Dev tool with no dependencies (Python 3.8+). The logic is small enough to port to
any language. Run: python3 build_prompts.py [grid.json] [prompts.json]
"""
import json
import sys
from pathlib import Path

here = Path(__file__).parent
grid_path = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "grid.json"
out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else here / "prompts.json"

g = json.loads(grid_path.read_text())
area = g["area"]
prompts = []

for ii, intent in enumerate(g["intents"]):
    for pi, phr in enumerate(g["phrasings"]):
        fast_q = (ii + pi * 2) % len(g["qualifiers"])
        for qi, qual in enumerate(g["qualifiers"]):
            if phr["id"] == "short":
                text = f"{intent['short']} {area['short']}{qual['short']}"
            else:
                text = (f"{intent['conv_lead']} {area['conversational']}"
                        f"{qual['conversational']}. {intent['conv_close']}")
            prompts.append({
                "id": f"{area['id']}.{intent['id']}.{qual['id']}.{phr['id']}",
                "text": text,
                "intent": intent["id"],
                "qualifier": qual["id"],
                "phrasing": phr["id"],
                "split": "holdout" if (ii + qi) % 5 in (0, 1) else "tuning",
                "fast_mode": qi == fast_q,
            })

out = {
    "grid_version": g["grid_version"],
    "area": area,
    "runs_per_prompt": g["runs_per_prompt"],
    "counts": {
        "total": len(prompts),
        "tuning": sum(p["split"] == "tuning" for p in prompts),
        "holdout": sum(p["split"] == "holdout" for p in prompts),
        "fast_mode": sum(p["fast_mode"] for p in prompts),
    },
    "prompts": prompts,
}
out_path.write_text(json.dumps(out, indent=2) + "\n")
print(json.dumps(out["counts"]))

"""Fixed local competitor panel, chosen solely from the previous Google batch."""
import json
from collections import Counter
from pathlib import Path

from analyze import HERE, TARGET, errors, fit, read


def count(rows):
    counts = Counter()
    for row in rows:
        if row["status"] == "ok":
            counts.update(set(row["businesses_mentioned_in_order"]))
    return counts


def select_panel():
    counts = count(read(HERE.parent / "pastis-organic" / "real.json"))
    return [TARGET] + sorted((name for name in counts if name != TARGET), key=lambda name: (-counts[name], name))[:10]


def score():
    members = select_panel()
    data = [read(HERE / (name + ".json")) for name in ("real", "simulated")]
    matches = set.intersection(*[{r["prompt"] for r in rows if r["status"] == "ok"} for rows in data])
    scored = [[r for r in rows if r["prompt"] in matches and r["status"] == "ok"] for rows in data]
    a, b = map(count, scored)
    na, nb = map(len, scored)
    if not na or not nb:
        raise ValueError("No scored data for the panel")
    items = [{"business_id": v, "google": a[v], "simulator": b[v], "google_rate": a[v] / na, "simulator_rate": b[v] / nb} for v in members]
    xx = [r["simulator_rate"] for r in items]
    yy = [r["google_rate"] for r in items]
    return {"google_scored": na, "simulator_scored": nb, "venues": items, "fit": fit(xx, yy), **errors(xx, yy)}


if __name__ == "__main__":
    import sys
    print(json.dumps(select_panel() if "--ids" in sys.argv else score(), indent=2, allow_nan=False))

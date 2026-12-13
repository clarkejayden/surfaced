"""Replay the locked repeated-question study from its public derivative records."""
from collections import Counter, defaultdict
import random
from statistics import mean

from packet import HERE, TARGET, digest, dump, load

METRICS = ("brier", "mae_pp", "bias_pp")


def cluster_draws(questions):
    groups = defaultdict(list)
    for index, q in enumerate(questions):
        groups[q["pastis_historical_positive"]].append(index)
    rng = random.Random(3526)
    return [[i for group in groups.values() for i in rng.choices(group, k=len(group))]
            for _ in range(10_000)]


def estimate(values, draws):
    if not values:
        return None
    samples = sorted(mean(values[i] for i in draw) for draw in draws)
    return {"value": mean(values), "ci95": [samples[249], samples[9749]]}


def metrics(questions, venues, methods):
    if not questions:
        return None
    draws = cluster_draws(questions)
    losses = {}
    result = {}
    for method in methods:
        losses[method] = {key: [] for key in METRICS}
        confusion = Counter(tp=0, fp=0, tn=0, fn=0)
        for q in questions:
            observed = [mean(venue in r["mentions"] for r in q["fresh"]) for venue in venues]
            forecast = [q["forecast"][venue][method] for venue in venues]
            gaps = [p-y for p, y in zip(forecast, observed)]
            for key, value in zip(METRICS, (mean(y*(1-p)**2 + (1-y)*p*p for p, y in zip(forecast, observed)),
                                            100*mean(map(abs, gaps)), 100*mean(gaps))):
                losses[method][key].append(value)
            if method in ("raw", "repeat"):
                for p, y in zip(forecast, observed):
                    calls_positive = p > 0 if method == "raw" else p >= .20
                    confusion[("t" if calls_positive == (y > 0) else "f") + ("p" if calls_positive else "n")] += 1
        result[method] = {key: estimate(values, draws) for key, values in losses[method].items()}
        if method in ("raw", "repeat"):
            tp, fp, tn, fn = (confusion[k] for k in ("tp", "fp", "tn", "fn"))
            result[method]["detection"] = {**confusion, "positives": tp+fn, "negatives": tn+fp,
                                           "correct": tp+tn, "recall": tp/(tp+fn) if tp+fn else None,
                                           "precision": tp/(tp+fp) if tp+fp else None}
    result["repeat_brier_difference"] = {
        method: estimate([a-b for a, b in zip(losses["repeat"]["brier"], losses[method]["brier"])], draws)
        for method in ("intent", "exact") if method in methods
    }
    return result


def score():
    locked = load(HERE / "locked.json")
    history = load(HERE / "history.json")
    receipt = load(HERE / "receipt.json")
    assert digest((HERE / "locked.json").read_bytes()) == receipt["seal"]["locked_sha256"]
    assert digest((HERE / "history.json").read_bytes()) == locked["history_sha256"]
    panel = locked["panel"]
    slots = {(x["prompt"], x["run"]): x for x in receipt["slots"]}
    scheduled = {(key, run) for key in locked["questions"] for run in range(3)}
    assert len(receipt["slots"]) == len(slots) == len(scheduled) == 78 and slots.keys() == scheduled
    questions = []
    for key, q in locked["questions"].items():
        fresh = [slots[key, i] for i in range(3)]
        for r in fresh:
            assert set(r["mentions"]) <= set(panel)
            assert r["status"] == "ok" or not r["mentions"]
        questions.append({**q, "fresh": fresh, "complete": all(r["status"] == "ok" for r in fresh),
                          "raw_runs": [r["haiku"]["status"] for r in history["questions"][key]["runs"]]})

    def analyze(group):
        eligible = [q for q in group if q["complete"]]
        raw_common = [q for q in eligible if "ok" in q["raw_runs"]]
        google_states = Counter(r["status"] for q in group for r in q["fresh"])
        raw_states = Counter(s for q in group for s in q["raw_runs"])
        return {
            "questions": len(group), "complete_google_questions": len(eligible),
            "scorable_google_slots": google_states["ok"], "google_slot_status": dict(google_states),
            "archive_raw_slot_status": dict(raw_states),
            "raw_common_questions": len(raw_common),
            "raw_complete_triples_on_common_support": sum(q["raw_runs"].count("ok") == 3 for q in raw_common),
            "raw_slots_on_common_support": sum(q["raw_runs"].count("ok") for q in raw_common),
            "fallback_questions": len(eligible) - len(raw_common),
            "fresh_positive_pastis_questions": sum(any(TARGET in r["mentions"] for r in q["fresh"]) for q in eligible),
            "fresh_pastis_mention_slots": sum(TARGET in r["mentions"] for q in eligible for r in q["fresh"]),
            "fresh_positive_panel_pairs": sum(any(v in r["mentions"] for r in q["fresh"]) for q in eligible for v in panel),
            "all_complete_google": {name: metrics(eligible, venues, ("repeat", "exact", "intent"))
                                    for name, venues in (("pastis", [TARGET]), ("panel", panel))},
            "raw_common_support": {name: metrics(raw_common, venues, ("repeat", "exact", "intent", "raw"))
                                   for name, venues in (("pastis", [TARGET]), ("panel", panel))},
            "raw_with_intent_fallback": {name: metrics(eligible, venues, ("raw_fallback",))
                                         for name, venues in (("pastis", [TARGET]), ("panel", panel))},
        }

    return {"overall": analyze(questions),
            "historically_positive": analyze([q for q in questions if q["pastis_historical_positive"]]),
            "historically_negative": analyze([q for q in questions if not q["pastis_historical_positive"]])}


if __name__ == "__main__":
    print(dump(score()), end="")

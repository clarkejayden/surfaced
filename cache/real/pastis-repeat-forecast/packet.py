"""Derive the historical rows and seal selection and probabilities offline."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

from forecast import intent_prior, repeat_probability

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SOURCE = HERE.parent
SEED = "pastis-repeat-forecast-v1"
COHORTS = {"organic": 15, "replication": 25, "fresh-validation": 30}
TARGET = "pastis"
WHERE = {"location": "Meatpacking District, New York, NY", "coordinates": {
    "latitude": 40.7406, "longitude": -74.008, "radius": 1000}, "language": "en"}
REGISTRY_SHA = "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0"


def digest(data):
    return sha256(data).hexdigest()


def dump(value):
    return json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def load(path):
    return json.loads(path.read_bytes())


def derive():
    hashes = {}

    def source(relative):
        raw = (SOURCE / relative).read_bytes()
        hashes[relative] = digest(raw)
        return json.loads(raw)

    panel = source("pastis-replication/panel-ids.json")
    assert len(panel) == len(set(panel)) == 11 and TARGET in panel
    history = {}
    seen_texts = set()
    for cohort, count in COHORTS.items():
        prefix = f"pastis-{cohort}/"
        prompts = source(prefix + ("fresh-prompts.json" if cohort == "organic" else "prompts.json"))
        assert len(prompts) == count
        slots = {(p["id"], run) for p in prompts for run in range(3)}
        if cohort == "fresh-validation":
            observations = source(prefix + "observations.json")
            manifest = source(prefix + "collection-manifest.json")
            assert manifest["settings"] == WHERE and manifest["registry_sha256"] == REGISTRY_SHA
            assert hashes[prefix + "observations.json"] == manifest["observations_sha256"]
            captures = {(r["prompt"], r["run"]): r["google"] for r in manifest["slots"]}
            labels = {(r["prompt"], r["run"]): (r["google"], r["haiku"]) for r in observations}
            assert len(observations) == len(captures) == len(manifest["slots"]) == len(slots)
            assert captures.keys() == labels.keys() == slots
        else:
            def archived(name, source_name):
                rows = source(prefix + name + ".json")
                assert len(rows) == len(slots)
                assert all(r["engine"] == "google_ai_mode" and r["source"] == source_name for r in rows)
                indexed = {(r["prompt"], r["run"]): r for r in rows}
                assert indexed.keys() == slots
                return indexed

            real, simulated = archived("real", "real"), archived("simulated", "simulated")
            labels = {key: (real[key], simulated[key]) for key in slots}
            captures = {key: {"captured_at": r["created_at"], "text_sha256": digest(r["raw_text"].encode())}
                        for key, r in real.items()}
        for p in prompts:
            key = p["id"]
            normalized = " ".join(p["text"].casefold().split())
            assert key not in history and normalized not in seen_texts
            seen_texts.add(normalized)
            entry = {"cohort": cohort, "intent": p["intent"], "text": p["text"], "runs": []}
            for run in range(3):
                slot = (key, run)
                item = {}
                for arm, label in zip(("google", "haiku"), labels[slot]):
                    mentions = label.get("mentions", label.get("businesses_mentioned_in_order"))
                    assert label["status"] in {"ok", "no_answer", "error", "missing"}
                    assert len(set(mentions)) == len(mentions) and (label["status"] == "ok" or not mentions)
                    item[arm] = {"status": label["status"], "mentions": [v for v in panel if v in mentions]}
                assert item["google"]["status"] == "ok"
                item.update({k: captures[slot][k] for k in ("captured_at", "text_sha256")})
                entry["runs"].append(item)
            history[key] = entry
    return {"source_sha256": hashes, "panel": panel, "questions": history}


def counts(question, arm, venue):
    rows = [r[arm] for r in question["runs"] if r[arm]["status"] == "ok"]
    return sum(venue in r["mentions"] for r in rows), len(rows)


def freeze(data):
    from fractions import Fraction

    history, panel = data["questions"], data["panel"]
    positives = sorted(key for key, q in history.items() if counts(q, "google", TARGET)[0])
    assert len(history) == 70 and len(positives) == 13
    remaining = set(history) - set(positives)
    questions = {}
    pairs = []

    def tier(p, n):
        same_intent = history[n]["intent"] == history[p]["intent"]
        same_cohort = history[n]["cohort"] == history[p]["cohort"]
        return {(True, True): 0, (True, False): 1, (False, True): 2, (False, False): 3}[same_intent, same_cohort]

    for p in positives:
        n = min(remaining, key=lambda key: (tier(p, key), digest(f"{SEED}:{key}".encode()), key))
        remaining.remove(n)
        pairs.append({"positive": p, "negative": n, "match_tier": tier(p, n)})
        for key in (p, n):
            q = history[key]
            questions[key] = {k: q[k] for k in ("cohort", "intent", "text")}
            predictions = {}
            for venue in panel:
                pool = [(qid, row["intent"], *counts(row, "google", venue)) for qid, row in history.items()]
                prior = intent_prior(pool, key, q["intent"])
                k, n_old = counts(q, "google", venue)
                h, n_raw = counts(q, "haiku", venue)
                predictions[venue] = {
                    "repeat": float(repeat_probability(k, n_old, prior)),
                    "exact": float(Fraction(k, n_old)),
                    "intent": float(prior),
                    "raw": float(Fraction(h, n_raw)) if n_raw else None,
                    "raw_fallback": float(Fraction(h, n_raw) if n_raw else prior),
                }
            questions[key].update({"pastis_historical_positive": key == p, "forecast": predictions})
    strata = []
    for cohort in COHORTS:
        for intent in sorted({q["intent"] for q in history.values()}):
            eligible = [k for k, q in history.items() if (q["cohort"], q["intent"]) == (cohort, intent)]
            strata.append({"cohort": cohort, "intent": intent, "eligible": len(eligible),
                           "historical_positive": sum(k in positives for k in eligible),
                           "selected_negative": sum(k in questions and k not in positives for k in eligible)})
    return {"seed": SEED, "panel": panel, "settings": WHERE, "registry_sha256": REGISTRY_SHA,
            "history_sha256": digest(dump(data).encode()), "pairs": pairs, "strata": strata,
            "match_tiers": dict(sorted(Counter(p["match_tier"] for p in pairs).items())),
            "questions": questions}


if __name__ == "__main__":
    historical = derive()
    frozen = freeze(historical)
    for name, value in (("history.json", historical), ("locked.json", frozen)):
        content = dump(value)
        if sys.argv[1:] == ["--write"]:
            (HERE / name).write_text(content)
        elif (HERE / name).read_text() != content:
            raise ValueError(f"{name} did not replay")

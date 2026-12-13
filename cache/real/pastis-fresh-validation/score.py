"""Score the protocol frozen at 2c54ac3. Python standard library, no provider calls."""
import importlib.util
import json
from collections import Counter, defaultdict
from fractions import Fraction
from hashlib import sha256
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
REPLICATION = HERE.parent / "pastis-replication"
SOURCES = (
    (HERE.parent / "pastis-organic", "fresh-prompts.json", "7b7d3d82ea22ef890c4ae70e92e6d332e7b6eab478617f696d745dfb274a41d6"),
    (REPLICATION, "prompts.json", "994c31a451347d089af41ea2b462a633f8f78965587cf32493132792df9ffe4e"),
)
MODELS = ("calibrated", "raw_haiku", "history", "always_absent")
STATES = {"ok", "no_answer", "error", "missing"}
spec = importlib.util.spec_from_file_location("original_gate", REPLICATION / "baseline-gate/analyze.py")
original_gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original_gate)


def load(path, digest=None):
    data = path.read_bytes()
    if digest and sha256(data).hexdigest() != digest:
        raise ValueError(f"Source does not match the frozen file: {path.name}")
    return json.loads(data)


def normalized(text):
    return " ".join(text.casefold().split())


def history_rates(venues, new_prompts):
    prior_questions = {}
    prior_rows = defaultdict(list)
    prior_texts = set()
    for folder, manifest, digest in SOURCES:
        prompts = load(folder / manifest)
        rows = load(folder / "real.json", digest)
        assert {(r["prompt"], r["run"]) for r in rows} == {(p["id"], i) for p in prompts for i in range(3)}
        assert len(rows) == 3 * len(prompts)
        for prompt in prompts:
            key = prompt["id"]
            text = normalized(prompt["text"])
            assert key not in prior_questions and text not in prior_texts
            prior_questions[key] = prompt["intent"]
            prior_texts.add(text)
        for row in rows:
            assert row["engine"] == "google_ai_mode" and row["source"] == "real" and row["status"] == "ok"
            prior_rows[row["prompt"]].append(set(row["businesses_mentioned_in_order"]))
    assert len(prior_questions) == 40 and Counter(prior_questions.values()) == {p["intent"]: 8 for p in new_prompts}
    assert not prior_texts.intersection(normalized(p["text"]) for p in new_prompts)
    by_intent = defaultdict(dict)
    for venue in venues:
        freqs = {q: Fraction(sum(venue in row for row in rows), len(rows)) for q, rows in prior_rows.items()}
        overall = mean(freqs.values())
        for intent in set(prior_questions.values()):
            values = [freqs[q] for q, category in prior_questions.items() if category == intent]
            by_intent[intent][venue] = mean([overall, *values])
    return by_intent


def forecasts(raw_rows, prior):
    """The forecast receives only Haiku mentions and rates from the previous audits."""
    predictions = {}
    for venue, historical in prior.items():
        raw = Fraction(sum(venue in row for row in raw_rows), len(raw_rows))
        predictions[venue] = {"calibrated": (raw + historical) / 2, "raw_haiku": raw,
                              "history": historical, "always_absent": Fraction(0)}
    return predictions


def index(rows, prompts):
    allowed = {(p["id"], i) for p in prompts for i in range(3)}
    result = {}
    for row in rows:
        key = row["prompt"], row["run"]
        assert key in allowed and key not in result
        for arm in ("haiku", "google"):
            s = row[arm]
            assert s["status"] in STATES and isinstance(s["mentions"], list)
            assert len(s["mentions"]) == len(set(s["mentions"]))
            assert s["status"] == "ok" or not s["mentions"]
        result[key] = row
    assert result.keys() == allowed, "Collection must explicitly account for every scheduled slot"
    return result


def metrics(questions, venues):
    if not questions:
        return None
    out = {}
    for model in MODELS:
        biases, absolute_errors, briers = [], [], []
        for q in questions:
            for venue in venues:
                prediction = q["forecast"][venue][model]
                actual = Fraction(sum(venue in row for row in q["google"]), len(q["google"]))
                gap = prediction - actual
                biases.append(gap)
                absolute_errors.append(abs(gap))
                briers.append(actual * (1 - prediction) ** 2 + (1 - actual) * prediction ** 2)
        out[model] = {"mean_bias_pp": 100 * mean(biases), "mae_pp": 100 * mean(absolute_errors),
                      "brier": mean(briers)}
    return out


def tests(questions):
    output = {}
    for model in ("calibrated", "raw_haiku"):
        gaps = [100 * (q["forecast"]["pastis"][model] - q["observed"]) for q in questions]
        output[model] = original_gate.equivalence(gaps) if len(set(gaps)) > 1 else None
    return output


def score():
    prompts = load(HERE / "prompts.json", "41e68bb9d931ed95591ccf273e8b60ab2c3fb820c9ddc49fbe23fd6023e06a41")
    assert sha256((HERE / "protocol.md").read_bytes()).hexdigest() == "8f24ece59a5f3e8f0e4691f9c75e68352e9ee2a2029ffb2150256e7d461bbe82"
    venues = load(REPLICATION / "panel-ids.json")
    priors = history_rates(venues, prompts)
    data = load(HERE / "observations.json")
    slots = index(data["rows"] if isinstance(data, dict) else data, prompts)
    coverage = {arm: dict(Counter(row[arm]["status"] for row in slots.values())) for arm in ("google", "haiku")}
    questions = []
    hits = Counter()
    for p in prompts:
        rows = [slots[p["id"], i] for i in range(3)]
        google, haiku = ([set(r[arm]["mentions"]) for r in rows if r[arm]["status"] == "ok"] for arm in ("google", "haiku"))
        if not google:
            continue
        actual = Fraction(sum("pastis" in r for r in google), len(google))
        predicted_any = any("pastis" in r for r in haiku)
        if actual:
            hits["google_positive_questions"] += 1
            hits["haiku_hits"] += int(predicted_any)
        else:
            hits["google_negative_questions"] += 1
            hits["haiku_false_positives"] += int(predicted_any)
            hits["negative_questions_with_no_scorable_haiku"] += int(not haiku)
        if haiku:
            questions.append({"prompt": p["id"], "intent": p["intent"], "google": google, "haiku": haiku,
                              "forecast": forecasts(haiku, priors[p["intent"]]), "observed": actual})
    complete = [q for q in questions if len(q["haiku"]) == len(q["google"]) == 3]
    eligible = len(questions) >= 0.95 * len(prompts) and all(s.get("ok", 0) >= 0.95 * len(slots) for s in coverage.values())
    model_tests = tests(questions)
    primary = model_tests["calibrated"]
    return {
        "fresh_questions": len(prompts), "scheduled_per_arm": len(slots), "coverage": coverage,
        "paired_questions": len(questions), "complete_questions": len(complete), "meets_coverage_gates": eligible,
        "primary_calibrated_mean_equivalence_and_coverage": bool(eligible and primary and primary["establishes_equivalence"]),
        "equivalence_tests": model_tests, "pastis": metrics(questions, ["pastis"]), "panel": metrics(questions, venues),
        "complete_case": {"tests": tests(complete), "pastis": metrics(complete, ["pastis"]), "panel": metrics(complete, venues)},
        "raw_haiku_positive_detection": {k: hits[k] for k in ("google_positive_questions", "haiku_hits",
            "google_negative_questions", "haiku_false_positives", "negative_questions_with_no_scorable_haiku")},
        "per_prompt": [{"prompt": q["prompt"], "intent": q["intent"], "google_runs": len(q["google"]),
                        "haiku_runs": len(q["haiku"]), "pastis_google": q["observed"], **q["forecast"]["pastis"]} for q in questions],
    }


if __name__ == "__main__":
    print(json.dumps(score(), default=float, indent=2, allow_nan=False))

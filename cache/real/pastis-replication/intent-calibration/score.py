"""Replay the fixed previous-audit calibration experiment with Python's standard library."""
import json
import random
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parents[2]
MODELS = ("claude", "blend", "intent_history", "always_absent")


def read(path):
    return json.loads(path.read_bytes())


def load_batch(folder, manifest, venues):
    prompts = read(folder / manifest)
    ids = {prompt["id"] for prompt in prompts}
    assert len(ids) == len(prompts)
    rates = {}
    coverage = {}
    for arm in ("real", "simulated"):
        rows = read(folder / (arm + ".json"))
        by_prompt = defaultdict(list)
        statuses = Counter()
        slots = set()
        for row in rows:
            slot = (row["prompt"], row["run"])
            assert slot not in slots and row["prompt"] in ids
            assert row["source"] == arm and row["engine"] == "google_ai_mode"
            slots.add(slot)
            statuses[row["status"]] += 1
            if row["status"] == "ok":
                by_prompt[row["prompt"]].append(set(row["businesses_mentioned_in_order"]))
        assert slots == {(q, run) for q in ids for run in range(3)}
        coverage[arm] = dict(scheduled=len(slots), statuses=dict(statuses))
        rates[arm] = {
            q: {v: sum(v in names for names in answers) / len(answers) for v in venues}
            for q, answers in by_prompt.items()
        }
    return prompts, rates, coverage


def loss(predicted, observed):
    return observed * (1 - predicted) ** 2 + (1 - observed) * predicted ** 2


def compare(questions, ids):
    # Each question has equal weight even when one of Claude's three runs abstained.
    scorecard = {}
    question_errors = []
    for q in questions:
        scores = {}
        for model in MODELS:
            scores[model] = {
                "brier": mean(loss(q["forecast"][v][model], q["actual"][v]) for v in ids),
                "mae": mean(abs(q["forecast"][v][model] - q["actual"][v]) for v in ids),
            }
        question_errors.append((q["intent"], scores))
    for model in MODELS:
        scorecard[model] = {m: mean(scores[model][m] for _, scores in question_errors) for m in ("brier", "mae")}
    groups = defaultdict(list)
    for intent, scores in question_errors:
        groups[intent].append(scores)
    comparisons = {}
    for other in ("claude", "intent_history"):
        per_intent = [[row["blend"]["brier"] - row[other]["brier"] for row in group] for group in groups.values()]
        rng = random.Random(20261212)
        draws = []
        for _ in range(10_000):
            total = sum(sum(rng.choices(group, k=len(group))) for group in per_intent)
            draws.append(total / len(questions))
        draws.sort()
        comparisons["blend_minus_" + other] = {
            "difference": scorecard["blend"]["brier"] - scorecard[other]["brier"],
            "interval_95": [draws[249], draws[9749]],
        }
    return {"models": scorecard, "paired_brier": comparisons}


def run():
    venues = read(ROOT / "pastis-replication/panel-ids.json")
    train, past, train_cov = load_batch(ROOT / "pastis-organic", "fresh-prompts.json", venues)
    test, later, test_cov = load_batch(ROOT / "pastis-replication", "prompts.json", venues)
    def texts(prompts):
        return {" ".join(p["text"].casefold().split()) for p in prompts}
    assert texts(train).isdisjoint(texts(test))
    assert len(train) == 15 and len(test) == 25 and len(venues) == len(set(venues)) == 11
    intents = defaultdict(list)
    for prompt in train:
        intents[prompt["intent"]].append(prompt["id"])
    priors = {}
    for v in venues:
        background = mean(r[v] for r in past["real"].values())
        priors[v] = {
            intent: mean([background] + [past["real"][q][v] for q in questions])
            for intent, questions in intents.items()
        }
    questions = []
    for prompt in test:
        q, intent = prompt["id"], prompt["intent"]
        if q not in later["real"] or q not in later["simulated"]:
            continue
        forecasts = {}
        for v in venues:
            raw = later["simulated"][q][v]
            history = priors[v][intent]
            forecasts[v] = dict(claude=raw, blend=(raw + history) / 2, intent_history=history, always_absent=0)
        questions.append(dict(id=q, intent=intent, forecast=forecasts, actual=later["real"][q]))
    return {
        "training_questions": len(train), "evaluation_questions": len(questions), "panel_size": len(venues),
        "training_coverage": train_cov, "test_coverage": test_cov,
        "panel": compare(questions, venues), "pastis": compare(questions, ["pastis"]),
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, allow_nan=False))

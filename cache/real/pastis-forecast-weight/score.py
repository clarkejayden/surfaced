"""Fit and score pinned public mention labels using Python 3.9+ standard library."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from fractions import Fraction
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from random import Random
from statistics import mean, stdev

from forecast import RUNS, fit_weight, predictions

HERE = Path(__file__).resolve().parent
REAL = HERE.parent
STATES = {"ok", "no_answer", "error", "missing", "invalid"}
ORIGINS = (("pastis-organic", "fresh-prompts.json"), ("pastis-replication", "prompts.json"))
MODELS = ("raw", "fixed", "learned", "history", "always_absent")
LOSSES = ("mae_pp", "brier")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def load(path, expected=None):
    data = path.read_bytes()
    if expected is not None:
        require(sha256(data).hexdigest() == expected, f"Checksum mismatch for {path}")
    return json.loads(data)


def dump(data):
    return json.dumps(data, indent=2, default=float, allow_nan=False)


def prompts_index(prompts, expected_size):
    index = {}
    texts = set()
    for prompt in prompts:
        key = prompt["id"]
        normalized = " ".join(prompt["text"].casefold().split())
        require(isinstance(key, str) and key and key not in index, f"Invalid or duplicate prompt: {key}")
        require(normalized and normalized not in texts, f"Empty or duplicate text: {key}")
        require(isinstance(prompt["intent"], str) and prompt["intent"], f"Invalid intent: {key}")
        index[key] = prompt["intent"]
        texts.add(normalized)
    require(len(index) == expected_size, f"Expected {expected_size} questions")
    return index, texts


def slots_index(prompts, rows, haiku_key):
    expected = {(key, run) for key in prompts for run in range(RUNS)}
    indexed = {}
    for row in rows:
        key = row["prompt"], row["run"]
        require(type(key[1]) is int and key in expected and key not in indexed,
                f"Unexpected or duplicate slot: {key}")
        indexed[key] = {}
        for arm, field in (("google", "google"), ("haiku", haiku_key)):
            label = row[field]
            status, mentions = label["status"], label["mentions"]
            require(status in STATES and isinstance(mentions, list) and
                    all(isinstance(venue, str) and venue for venue in mentions) and
                    len(mentions) == len(set(mentions)) and (status == "ok" or not mentions),
                    f"Invalid {field} labels at {key}")
            indexed[key][arm] = status, set(mentions)
    require(indexed.keys() == expected, "Every scheduled slot must be present")
    return indexed


def archive_rows(load_original, folder):
    merged = {}
    for arm, name, source in (("google", "real.json", "real"), ("haiku", "simulated.json", "simulated")):
        for row in load_original(f"{folder}/{name}"):
            key = row["prompt"], row["run"]
            combined = merged.setdefault(key, {"prompt": key[0], "run": key[1]})
            require(arm not in combined and row["source"] == source and row["engine"] == "google_ai_mode",
                    f"Invalid archived {arm} record for {key}")
            combined[arm] = {"status": row["status"], "mentions": row["businesses_mentioned_in_order"]}
    return merged.values()


def summaries(prompts, slots, venues):
    for key, intent in prompts.items():
        row = {"prompt": key, "intent": intent}
        for arm in ("google", "haiku"):
            scored = [labels for run in range(RUNS)
                      for status, labels in [slots[key, run][arm]] if status == "ok"]
            row[arm] = len(scored), {venue: sum(venue in labels for labels in scored) for venue in venues}
        yield row


def history(rows, intents, venues):
    """One overall-rate pseudo-question per intent, constructed from the supplied questions."""
    require(rows and all(row["google"][0] > 0 for row in rows), "History needs scorable Google rates")
    prior = {intent: {} for intent in intents}
    for venue in venues:
        rates = [(row["intent"], Fraction(row["google"][1][venue], row["google"][0])) for row in rows]
        overall = mean(rate for _, rate in rates)
        for intent in prior:
            prior[intent][venue] = mean([overall, *(rate for category, rate in rates if category == intent)])
    return prior


def training_context(manifest):
    def original(name):
        return load(REAL / name, manifest["sha256"][name])

    venues = original("pastis-replication/panel-ids.json")
    require(len(venues) == len(set(venues)) == 11 and "pastis" in venues, "Invalid panel")
    training = []
    keys, texts = set(), set()
    for (folder, filename), size in zip(ORIGINS, (15, 25)):
        prompts, normalized = prompts_index(original(f"{folder}/{filename}"), size)
        require(not keys.intersection(prompts) and not texts.intersection(normalized), "Training overlap")
        keys.update(prompts)
        texts.update(normalized)
        slots = slots_index(prompts, archive_rows(original, folder), "haiku")
        training.extend(summaries(prompts, slots, venues))
    intents = Counter(row["intent"] for row in training)
    require(len(intents) == 5 and set(intents.values()) == {8}, "Unexpected training intent counts")
    require(all(row["google"][0] == RUNS for row in training), "Original Google labels must all be scorable")
    return training, intents, venues, keys, texts


def fit(training, intents, venues):
    terms = []
    for question in training:
        other = [row for row in training if row["prompt"] != question["prompt"]]
        prior = history(other, intents, venues)[question["intent"]]
        google_n, google_counts = question["google"]
        haiku_n, haiku_counts = question["haiku"]
        terms.extend((prior[v], Fraction(google_counts[v], google_n), haiku_counts[v], haiku_n) for v in venues)
    weight, numerator, denominator = fit_weight(terms)
    return {
        "weight_fraction": str(weight), "weight": float(weight),
        "numerator": str(numerator), "denominator": str(denominator), "zero_denominator": not denominator,
        "questions": len(training), "venue_count": len(venues),
        "scorable_haiku_slots": sum(row["haiku"][0] for row in training),
        "priors_fraction": {intent: {v: str(rate) for v, rate in priors.items()}
                            for intent, priors in history(training, intents, venues).items()},
    }


def question_scores(row, prior, weight, venues):
    google_n, google_counts = row["google"]
    haiku_n, haiku_counts = row["haiku"]
    for venue in venues:
        actual = Fraction(google_counts[venue], google_n)
        rates = predictions(prior[venue], weight, haiku_counts[venue], haiku_n)
        rates["always_absent"] = Fraction(0)
        yield venue, actual, rates


def question_losses(scores, venues, models):
    return {
        model: {
            "bias_pp": 100 * mean(scores[v][1][model] - scores[v][0] for v in venues),
            "mae_pp": 100 * mean(abs(scores[v][1][model] - scores[v][0]) for v in venues),
            "brier": mean(scores[v][0] * (1 - 2 * scores[v][1][model]) + scores[v][1][model] ** 2
                          for v in venues),
        }
        for model in models
    }


def intervals(questions, losses, gate):
    rng = Random(19)
    strata = defaultdict(list)
    for index, question in enumerate(questions):
        strata[question["intent"]].append(index)
    groups = [strata[intent] for intent in sorted(strata)]
    keys = [(model, loss) for model in MODELS if model != "learned" for loss in LOSSES]
    differences = [tuple(float(row["learned"][loss] - row[model][loss]) for model, loss in keys)
                   for row in losses]
    draws = [[] for _ in keys]
    for _ in range(10_000):
        selected = [differences[rng.choice(group)] for group in groups for _ in group]
        for output, delta in zip(draws, zip(*selected)):
            output.append(sum(delta) / len(questions))
    results = defaultdict(dict)
    for (model, loss), values, deltas in zip(keys, draws, zip(*differences)):
        values.sort()
        results[model][loss] = {"difference": mean(deltas),
                                "ci90": [gate.percentile(values, bound) for bound in (.05, .95)]}
    return results


def metrics(questions, scores, venues, gate, models=MODELS):
    if not questions:
        return None
    losses = [question_losses(scores[row["prompt"]], venues, models) for row in questions]
    return {
        "questions": len(questions),
        "models": {model: {key: mean(row[model][key] for row in losses) for key in losses[0][model]}
                   for model in models},
        "tost": {model: tost([row[model]["bias_pp"] for row in losses], gate) for model in models}
        if len(venues) == 1 else None,
        "learned_minus_comparator": intervals(questions, losses, gate) if models == MODELS else None,
    }


def tost(gaps, gate):
    if len(gaps) < 2 or stdev(gaps) == 0:
        return None
    return gate.equivalence(gaps)


def detections(questions, scores, venues, models):
    result = {}
    for model in models:
        tally = Counter(dict.fromkeys(("positive", "negative", "hits", "false_positives",
                                       "abstained_positive", "abstained_negative"), 0))
        for row in questions:
            for venue in venues:
                actual, rates = scores[row["prompt"]][venue]
                predicted = rates[model]
                tally["positive" if actual else "negative"] += 1
                if predicted is None:
                    tally["abstained_positive" if actual else "abstained_negative"] += 1
                elif predicted >= Fraction(1, 3):
                    tally["hits" if actual else "false_positives"] += 1
        result[model] = {**tally, "recall": Fraction(tally["hits"], tally["positive"]) if tally["positive"] else None,
                         "false_positive_rate": Fraction(tally["false_positives"], tally["negative"])
                         if tally["negative"] else None}
    return result


def evaluate(prompts, slots, venues, coefficient, gate):
    priors = {intent: {v: Fraction(p) for v, p in by_venue.items()}
              for intent, by_venue in coefficient["priors_fraction"].items()}
    weight = Fraction(coefficient["weight_fraction"])
    coverage = {arm: dict(sorted(Counter(row[arm][0] for row in slots.values()).items()))
                for arm in ("google", "haiku")}
    observed = [row for row in summaries(prompts, slots, venues) if row["google"][0]]
    paired = [row for row in observed if row["haiku"][0]]
    complete = [row for row in paired if row["haiku"][0] == row["google"][0] == RUNS]
    scores = {row["prompt"]: {v: (actual, rates) for v, actual, rates in
              question_scores(row, priors[row["intent"]], weight, venues)} for row in observed}
    groups = {"pastis": ["pastis"], "panel": venues}
    return {
        "coverage": {
            "planned_questions": len(prompts), "scheduled_runs_per_side": len(slots),
            "reference_questions": len(observed), "paired_questions": len(paired), "complete_questions": len(complete),
            "paired_fraction": Fraction(len(paired), len(prompts)),
            "status_counts": coverage,
            "scorable_run_fractions": {arm: Fraction(counts.get("ok", 0), len(slots))
                                       for arm, counts in coverage.items()},
            "meets_original_gates": 20 * len(paired) >= 19 * len(prompts) and
            all(20 * counts.get("ok", 0) >= 19 * len(slots) for counts in coverage.values()),
        },
        "paired": {name: metrics(paired, scores, group, gate) for name, group in groups.items()},
        "complete_case": {name: metrics(complete, scores, group, gate) for name, group in groups.items()},
        "history_standalone": {name: metrics(observed, scores, group, gate, ("history",))
                               for name, group in groups.items()},
        "detection": {
            name: {"all_reference_raw": detections(observed, scores, group, ("raw",)),
                   "paired": detections(paired, scores, group, MODELS),
                   "complete_case": detections(complete, scores, group, MODELS)}
            for name, group in groups.items()
        },
        "per_question_pastis": [
            {"prompt": row["prompt"], "intent": row["intent"], "google_runs": row["google"][0],
             "haiku_runs": row["haiku"][0], "google_mention_rate": scores[row["prompt"]]["pastis"][0],
             **scores[row["prompt"]]["pastis"][1]} for row in observed
        ],
    }



def utility(result, prospective):
    pastis, panel = (result["paired"][name] for name in ("pastis", "panel"))
    recall = result["detection"]["pastis"]["paired"]
    raw, learned = recall["raw"], recall["learned"]
    tests = {
        "prospective": prospective,
        "coverage": result["coverage"]["meets_original_gates"],
        "pastis_mean_equivalence": bool(pastis and pastis["tost"]["learned"]
                                         and pastis["tost"]["learned"]["establishes_equivalence"]),
        "no_mae_or_brier_deterioration_vs_fixed_or_raw": bool(pastis and panel and all(
            scope["models"]["learned"][loss] <= scope["models"][model][loss]
            for scope in (pastis, panel) for loss in LOSSES for model in ("raw", "fixed"))),
        "panel_brier_below_history_and_absence": bool(panel and all(
            panel["models"]["learned"]["brier"] < panel["models"][model]["brier"]
            for model in ("history", "always_absent"))),
        "panel_brier_interval_support_vs_fixed_and_history": bool(panel and all(
            panel["learned_minus_comparator"][model]["brier"]["ci90"][1] < 0
            for model in ("fixed", "history"))),
        "at_least_30_paired_pastis_positives": raw["positive"] >= 30,
        "pastis_detection_preserved": learned["hits"] >= raw["hits"]
                                      and learned["false_positives"] <= raw["false_positives"],
    }
    return {"gates": tests, "qualifies_for_deployment": all(tests.values())}


def gate_module(manifest):
    name = "pastis-replication/baseline-gate/analyze.py"
    path = REAL / name
    require(digest(path) == manifest["sha256"][name], "Original equivalence implementation changed")
    spec = importlib.util.spec_from_file_location("original_gate", path)
    gate = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gate)
    return gate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    freeze = subcommands.add_parser("freeze-fit")
    freeze.add_argument("--utc", required=True, help="Fit timestamp in ISO 8601 UTC")
    subcommands.add_parser("retrospective")
    discovery = subcommands.add_parser("prospective")
    discovery.add_argument("cohort", type=Path, help="Discovery folder with pinned prompts.json and protocol.md")
    discovery.add_argument("observations", type=Path, help="Final labels export, with google and baseline fields")
    discovery.add_argument("--sha256", required=True, help="Expected digest from the exported labels receipt")
    discovery.add_argument("--source-commit", help="Discovery branch commit containing the label export")
    args = parser.parse_args()

    manifest = load(HERE / "inputs.json")
    training, intents, venues, keys, texts = training_context(manifest)
    if args.command == "freeze-fit":
        timestamp = datetime.fromisoformat(args.utc.replace("Z", "+00:00"))
        require(timestamp.utcoffset() == timezone.utc.utcoffset(timestamp), "Fit timestamp must be in UTC")
        print(dump({"fitted_at_utc": args.utc, "input_manifest_sha256": digest(HERE / "inputs.json"),
                    **fit(training, intents, venues)}))
        return

    coefficient = load(HERE / "coefficient.json")
    require(coefficient["input_manifest_sha256"] == digest(HERE / "inputs.json")
            and all(coefficient[k] == v for k, v in fit(training, intents, venues).items()),
            "Committed coefficient does not replay from the pinned training inputs")
    retrospective = "pastis-fresh-validation/prompts.json"
    old_prompts = load(REAL / retrospective, manifest["sha256"][retrospective])
    metadata = {
        "cohort": args.command, "coefficient_sha256": digest(HERE / "coefficient.json"),
        "scoring_protocol_sha256": digest(HERE / "protocol.md"),
        "forecast_code_sha256": digest(HERE / "forecast.py"),
        "scoring_code_sha256": digest(HERE / "score.py"),
    }
    if args.command == "retrospective":
        prompts = old_prompts
        path = REAL / "pastis-fresh-validation/observations.json"
        expected = manifest["sha256"]["pastis-fresh-validation/observations.json"]
        arm = "haiku"
        metadata["source_commit"] = manifest["original_pr35_commit"]
    else:
        registered = manifest["discovery_preregistration"]
        require(digest(args.cohort / "protocol.md") == registered["protocol_sha256"], "Discovery protocol changed")
        prompts = load(args.cohort / "prompts.json", registered["prompts_sha256"])
        old_ids, old_text = prompts_index(old_prompts, 30)
        keys.update(old_ids)
        texts.update(old_text)
        path, expected, arm = args.observations, args.sha256, "baseline"
        metadata["source_commit"] = args.source_commit
        metadata["discovery_preregistration"] = registered
    index, normalized = prompts_index(prompts, 30)
    require(not keys.intersection(index) and not texts.intersection(normalized), "Validation question overlap")
    require(Counter(index.values()) == {intent: 6 for intent in intents}, "Unexpected validation intent counts")
    data = load(path, expected)
    slots = slots_index(index, data["rows"] if isinstance(data, dict) else data, arm)
    metadata["observations_sha256"] = expected
    metadata["haiku_field"] = arm
    result = evaluate(index, slots, venues, coefficient, gate_module(manifest))
    print(dump({**metadata, **result, "utility": utility(result, args.command == "prospective")}))


if __name__ == "__main__":
    main()

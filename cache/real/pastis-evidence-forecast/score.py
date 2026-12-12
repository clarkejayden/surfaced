"""Score the committed probability lock against the public discovery labels offline."""
import argparse
from collections import Counter
import json
from math import fsum, isfinite
from pathlib import Path
from random import Random
import runpy
from statistics import mean, stdev

from forecast import HERE, INPUTS, METHODS, PANEL_SHA, ROOT, canonical, check_prompts, digest, hits, load, slots

LOCK_SHA = "7964b6838c2356a598946e3088eff16efa436891a71f5b640a4690bd2a1d4881"


def quantile(sorted_values, probability):
    index = (len(sorted_values) - 1) * probability
    lower = int(index)
    return sorted_values[lower] + (sorted_values[lower + 1] - sorted_values[lower]) * (index - lower)


def differences(per_q):
    if not per_q:
        return {}
    rng = Random(19)
    n = len(per_q)
    # Reuse the prompt sample across every model and endpoint.
    samples = [[rng.randrange(n) for _ in range(n)] for _ in range(10_000)]
    out = {}
    for metric in ("brier", "mae_pp"):
        out[metric] = {}
        for comparator in METHODS[1:]:
            gaps = [row["candidate"][metric] - row[comparator][metric] for row in per_q]
            draws = sorted(fsum(gaps[i] for i in sample) / n for sample in samples)
            out[metric][comparator] = {
                "candidate_minus_comparator": mean(gaps),
                "ci90": [quantile(draws, 0.05), quantile(draws, 0.95)],
            }
    return out


def discrimination(pairs):
    positive = [score for outcome, score in pairs if outcome]
    negative = [score for outcome, score in pairs if not outcome]
    return {
        "positive_questions": len(positive), "negative_questions": len(negative),
        "mean_probability_positive": mean(positive) if positive else None,
        "mean_probability_negative": mean(negative) if negative else None,
        "roc_auc": (mean(int(p > n) + 0.5 * int(p == n) for p in positive for n in negative)
                    if positive and negative else None),
    }


def metrics(questions, indices):
    per_q = []
    for q in questions:
        kp = {}
        for model in METHODS:
            preds = [q["p"][model][i] for i in indices]
            actual = [q["rates"][i] for i in indices]
            kp[model] = {
                "mean_bias_pp": 100 * mean(p - y for p, y in zip(preds, actual)),
                "mae_pp": 100 * mean(abs(p - y) for p, y in zip(preds, actual)),
                "brier": mean(y * (1 - p) ** 2 + (1 - y) * p ** 2 for p, y in zip(preds, actual)),
            }
        per_q.append(kp)
    return {
        "models": ({m: {key: mean(row[m][key] for row in per_q) for key in per_q[0][m]} for m in METHODS}
                   if per_q else {}),
        "paired_differences": differences(per_q),
    }


def cohort(questions, panel, original_gate):
    pastis = panel.index("pastis")
    tost = {}
    for method in METHODS:
        gaps = [100 * (q["p"][method][pastis] - q["rates"][pastis]) for q in questions]
        tost[method] = original_gate(gaps) if len(gaps) >= 2 and stdev(gaps) > 0 else None
    target = metrics(questions, [pastis])
    target["equivalence_tests"] = tost
    return {
        "questions": len(questions), "pastis": target, "panel": metrics(questions, range(len(panel))),
        "discrimination_by_venue": {
            venue: {
                m: discrimination([(q["rates"][i] > 0, q["p"][m][i]) for q in questions]) for m in METHODS
            } for i, venue in enumerate(panel)
        },
        "pastis_raw_detection": {
            "positives": sum(q["rates"][pastis] > 0 for q in questions),
            "negatives": sum(q["rates"][pastis] == 0 for q in questions),
            "hits": sum(q["rates"][pastis] > 0 and q["p"]["raw"][pastis] > 0 for q in questions),
            "false_positives": sum(q["rates"][pastis] == 0 and q["p"]["raw"][pastis] > 0 for q in questions),
        },
    }


def score(packet):
    lock = load(HERE / "predictions.json", LOCK_SHA)
    assert lock["protocol_sha256"] == digest((HERE / "protocol.md").read_bytes())
    assert lock["inputs_sha256"] == digest((HERE / "inputs.json").read_bytes())
    panel = load(ROOT / "cache/real/pastis-replication/panel-ids.json", PANEL_SHA)
    assert panel == lock["panel"]
    holdout = INPUTS["holdout"]
    hashes = holdout["raw_sha256"]
    prompts = load(packet / "prompts.json", holdout["public_sha256"]["prompts.json"])
    check_prompts(prompts)
    manifest_path = packet / "collection-manifest.json"
    manifest_sha = digest(manifest_path.read_bytes())
    manifest = load(manifest_path, manifest_sha)
    assert manifest["evidence"]["sha256"] == hashes["frozen.json"]
    assert manifest["evidence"]["ranked_evidence_sha256"] == hashes["ranked-evidence.json"]
    assert manifest["registry_sha256"] == hashes["businesses.json"]
    assert manifest["forecast_seal_sha256"] == hashes["forecast-seal.json"]
    assert manifest["forecast_seal"]["artifacts"]["model-labels.json"] == hashes["model-labels.json"]
    observations_sha = manifest["observations_sha256"]
    rows = load(packet / "observations.json", observations_sha)
    outcomes = slots(rows, prompts, ("google", "baseline"))
    assert [(row["prompt"], row["intent"]) for row in lock["predictions"]] == [
        (p["id"], p["intent"]) for p in prompts
    ]
    coverage = {arm: dict(Counter(label["status"] for q in outcomes.values() for label in q[arm]))
                for arm in ("google", "baseline")}
    for arm in coverage:
        assert sum(coverage[arm].values()) == 90

    paired, complete = [], []
    total_positives = Counter()
    dropped_positives = Counter()
    raw_unscorable = 0
    for pred in lock["predictions"]:
        q = outcomes[pred["prompt"]]
        assert digest(canonical(q["baseline"])) == pred["baseline_sha256"]
        assert [r["status"] for r in q["baseline"]] == pred["baseline_statuses"]
        real, raw = hits(q["google"]), hits(q["baseline"])
        assert (not raw) == pred["insufficient_raw_evidence"]
        raw_unscorable += int(not raw)
        assert list(pred["p"]) == list(METHODS)
        for method, probs in pred["p"].items():
            assert len(probs) == len(panel)
            if not raw and method in ("raw", "fixed"):
                assert all(p is None for p in probs)
            else:
                assert all(isfinite(p) and 0 <= p <= 1 for p in probs)
        if not real:
            continue
        rates = [mean(venue in label for label in real) for venue in panel]
        for i, venue in enumerate(panel):
            total_positives[venue] += int(rates[i] > 0)
            dropped_positives[venue] += int(rates[i] > 0 and not raw)
        if raw:
            row = {"p": pred["p"], "rates": rates}
            paired.append(row)
            if len(raw) == len(real) == 3:
                complete.append(row)

    gate = runpy.run_path(str(ROOT / "cache/real/pastis-replication/baseline-gate/analyze.py"))["equivalence"]
    common = cohort(paired, panel, gate)
    meets_coverage = len(paired) >= 29 and all(arm.get("ok", 0) >= 86 for arm in coverage.values())
    contrasts = common["panel"]["paired_differences"].get("brier", {})
    tost = common["pastis"]["equivalence_tests"]["candidate"]
    return {
        "prediction_sha256": LOCK_SHA, "observations_sha256": observations_sha,
        "collection_manifest_sha256": manifest_sha, "planned_questions": len(prompts),
        "scheduled_runs_per_arm": 90, "coverage": coverage,
        "questions_without_scorable_baseline": raw_unscorable,
        "meets_coverage_guardrail": meets_coverage,
        "candidate_passes_equivalence_and_coverage": bool(meets_coverage and tost and tost["establishes_equivalence"]),
        "candidate_beats_fixed_and_coverage": bool(meets_coverage and contrasts and contrasts["fixed"]["ci90"][1] < 0),
        "candidate_evidence_benefit": bool(meets_coverage and contrasts and contrasts["fixed"]["ci90"][1] < 0
                                          and contrasts["no_evidence"]["ci90"][1] < 0),
        "google_positive_questions_total": dict(total_positives),
        "google_positive_questions_dropped_from_pairing": dict(dropped_positives),
        "paired": common, "complete_case": cohort(complete, panel, gate),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packet", type=Path, required=True, help="public discovery packet (prompts, observations, manifest)")
    args = parser.parse_args()
    print(json.dumps(score(args.packet), indent=2, allow_nan=False))

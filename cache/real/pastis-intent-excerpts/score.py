"""Replay the exploratory comparison from public labels. Standard library; no provider calls."""
import argparse
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import random
from statistics import mean
import sys

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
PRIOR = HERE.parent / "pastis-fresh-validation"
spec = importlib.util.spec_from_file_location("fresh_score", PRIOR / "score.py")
fresh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fresh)
ARMS = ("baseline", "candidate")
FORECASTS = ("raw_haiku", "calibrated")
TARGET = "pastis"


def counts(predicted, actual, universe):
    return {"hits": len(predicted & actual), "positive": len(actual),
            "spurious": len(predicted - actual), "negative": len(universe - actual)}


def source_coverage(data, grouped, venues):
    details = []
    totals = {}
    for row in data["sources"]:
        q = row["prompt"]
        actual = set().union(*(s["google"]["mentions"] for s in grouped[q] if s["google"]["status"] == "ok"))
        diagnostics = {key: set(value) for key, value in row.items() if key != "prompt"}
        diagnostics["full_publisher_or_inherited"] = diagnostics["full_publisher"] | diagnostics["inherited_search"]
        diagnostics["full_text_or_inherited"] = diagnostics["full_text"] | diagnostics["inherited_search"]
        details.append({"prompt": q, "google_positive": sorted(actual), "evidence": {
            key: {"matched": sorted(matches), "hits": sorted(matches & actual), "spurious": sorted(matches - actual)}
            for key, matches in diagnostics.items()}})
        for key, matches in diagnostics.items():
            total = totals.setdefault(key, {"panel": Counter(), "target": Counter()})
            total["panel"].update(counts(matches, actual, set(venues)))
            total["target"].update(counts(matches & {TARGET}, actual & {TARGET}, {TARGET}))
    return {"totals": totals, "per_prompt": details}


def take(rows, arm, field="mentions"):
    return [set(row[arm][field]) for row in rows if row[arm]["status"] == "ok"]


def question(prompt, rows, priors):
    google = take(rows, "google")
    actual = F(sum(TARGET in r for r in google), len(google))
    return {
        arm: {"prompt": prompt["id"], "intent": prompt["intent"], "google": google,
              "haiku": take(rows, arm), "observed": actual,
              "forecast": fresh.forecasts(take(rows, arm), priors[prompt["intent"]]) if take(rows, arm) else None}
        for arm in ARMS
    }


def detection(pairs, grouped, venues):
    out = {}
    for arm in ARMS:
        buckets = {}
        for pair in pairs:
            q = pair[arm]
            actual = set().union(*q["google"])
            any_mention = set().union(*q["haiku"])
            rows = grouped[q["prompt"]]
            audit_predictions = {field: set().union(*(row[arm + "_audit"][field] for row in rows))
                                 for field in ("explicit", "grounded")}
            predictions = {"any_rendered_mention": any_mention, **audit_predictions, **{
                model + "_at_least_half": {v for v in venues if q["forecast"][v][model] >= F(1, 2)}
                for model in FORECASTS}}
            for method, items in predictions.items():
                bucket = buckets.setdefault(method, {"panel": Counter(), "target": Counter()})
                bucket["panel"].update(counts(items, actual, set(venues)))
                bucket["target"].update(counts(items & {TARGET}, actual & {TARGET}, {TARGET}))
        out[arm] = buckets
    return out


def cluster_delta(values):
    if not values:
        return None
    rng = random.Random(19)
    ordered = sorted(mean(rng.choices(values, k=len(values))) for _ in range(2000))
    return {"candidate_minus_baseline": mean(values), "ci90_prompt_bootstrap": [ordered[100], ordered[1899]]}


def compare(pairs, venues, eligible=None):
    out = {"prompts": len(pairs)}
    if not pairs:
        return out
    per_prompt_metrics = {arm: [] for arm in ARMS}
    for arm in ARMS:
        questions = [pair[arm] for pair in pairs]
        tests = fresh.tests(questions)
        out[arm] = {"pastis": fresh.metrics(questions, [TARGET]), "panel": fresh.metrics(questions, venues),
                    "tost": tests}
        if eligible is not None:
            out[arm]["calibrated_gate_passes"] = bool(
                eligible[arm] and tests["calibrated"] and tests["calibrated"]["establishes_equivalence"])
        per_prompt_metrics[arm] = [
            {"pastis": fresh.metrics([q], [TARGET]), "panel": fresh.metrics([q], venues)}
            for q in questions
        ]
    out["deltas"] = {
        scope: {model: {metric: cluster_delta([
            new[scope][model][metric] - old[scope][model][metric]
            for old, new in zip(per_prompt_metrics["baseline"], per_prompt_metrics["candidate"])
        ]) for metric in ("mean_bias_pp", "mae_pp", "brier")} for model in FORECASTS}
        for scope in ("pastis", "panel")
    }
    return out


def run(data):
    manifest = fresh.load(HERE / "source-manifest.json", data["source_manifest_sha256"])
    for file, field in (("protocol.md", "protocol_sha256"), ("excerpt.ts", "rule_sha256")):
        assert sha256((HERE / file).read_bytes()).hexdigest() == manifest[field]
    prompts = fresh.load(PRIOR / "prompts.json")
    assert [q["prompt"] for q in manifest["queries"]] == [p["id"] for p in prompts]
    assert [q["prompt"] for q in data["sources"]] == [p["id"] for p in prompts]
    venues = fresh.load(HERE.parent / "pastis-replication/panel-ids.json")
    priors = fresh.history_rates(venues, prompts)
    baseline = fresh.load(PRIOR / "observations.json")
    index = fresh.index([{"prompt": r["prompt"], "run": r["run"],
                          "google": r["google"], "haiku": r["candidate"]} for r in data["observations"]], prompts)
    original_by_slot = {(r["prompt"], r["run"]): r for r in baseline}
    rows_by_slot = {(r["prompt"], r["run"]): r for r in data["observations"]}
    grouped = {p["id"]: [rows_by_slot[p["id"], run] for run in range(3)] for p in prompts}
    for key, row in rows_by_slot.items():
        for arm in ("google", "baseline"):
            original = original_by_slot[key]["haiku" if arm == "baseline" else arm]
            assert row[arm] == {**original, "mentions": [v for v in original["mentions"] if v in venues]}
        for arm in ARMS:
            assert set(row[arm + "_audit"]["grounded"]) <= set(row[arm + "_audit"]["explicit"])
            assert set(row[arm + "_audit"]["explicit"]) <= set(row[arm]["mentions"])

    coverage = {arm: dict(Counter(row[arm]["status"] for row in rows_by_slot.values()))
                for arm in ("google", *ARMS)}
    common = []
    complete = []
    common_slots = []
    shared_count = 0
    per_prompt = []
    standalone_baseline = []
    for p in prompts:
        q = p["id"]
        rows = grouped[q]
        scorable = {arm: len(take(rows, arm)) for arm in coverage}
        shared = [row for row in rows if all(row[arm]["status"] == "ok" for arm in coverage)]
        shared_count += len(shared)
        if shared:
            common_slots.append(question(p, shared, priors))
        if scorable["baseline"] and scorable["google"]:
            standalone_baseline.append(question(p, rows, priors)["baseline"])
        detail = {"prompt": q, "intent": p["intent"], "scorable": scorable, "shared_slots": len(shared),
                  "google": {v: F(sum(v in r for r in take(rows, "google")), scorable["google"])
                             for v in venues} if scorable["google"] else None}
        if all(scorable.values()):
            pair = question(p, rows, priors)
            common.append(pair)
            if len(shared) == 3:
                complete.append(pair)
        for arm in ARMS:
            if not scorable["google"] or not scorable[arm]:
                detail[arm] = None
                continue
            forecast = question(p, rows, priors)[arm]
            detail[arm] = {"forecast": forecast["forecast"],
                           "target": fresh.metrics([forecast], [TARGET]), "panel": fresh.metrics([forecast], venues)}
        per_prompt.append(detail)
    eligible = {arm: len(common) >= .95 * len(prompts) and all(
        coverage[a].get("ok", 0) >= .95 * len(index) for a in ("google", arm)) for arm in ARMS}
    planned = {}
    for arm in ARMS:
        hits = Counter()
        for rows in grouped.values():
            google_rows = take(rows, "google")
            if not google_rows:
                continue
            haiku_rows = take(rows, arm)
            actual = any(TARGET in r for r in google_rows)
            predicted = any(TARGET in r for r in haiku_rows)
            hits.update({"positive": int(actual), "hits": int(actual and predicted),
                         "negative": int(not actual), "spurious": int(not actual and predicted),
                         "positive_no_scorable": int(actual and not haiku_rows),
                         "negative_no_scorable": int(not actual and not haiku_rows)})
        planned[arm] = hits
    original = fresh.score()
    assert fresh.metrics(standalone_baseline, venues) == original["panel"]
    assert fresh.metrics(standalone_baseline, [TARGET]) == original["pastis"]
    assert fresh.tests(standalone_baseline) == original["equivalence_tests"]
    source = source_coverage(data, grouped, venues)
    all_prose = {arm: {"panel": Counter(), "target": Counter()} for arm in ARMS}
    for row in rows_by_slot.values():
        for arm in ARMS:
            labels = row[arm + "_audit"]
            quoted = set(row[arm]["mentions"]) - set(labels["explicit"])
            unsupported = set(labels["explicit"]) - set(labels["grounded"])
            for scope, subset in (("panel", set(venues)), ("target", {TARGET})):
                all_prose[arm][scope].update({
                    "quote_only_mentions": len(quoted & subset),
                    "explicit_recommendations": len(set(labels["explicit"]) & subset),
                    "without_descriptive_publisher_citation": len(unsupported & subset),
                })
    return {"exploratory": True, "scheduled_per_arm": len(index), "coverage": coverage,
            "common_prompt_and_run_coverage_gate": eligible, "shared_scorable_slots": shared_count,
            "raw_target_detection_all_planned_prompts": planned,
            "common_prompt": compare(common, venues, eligible),
            "shared_slot_sensitivity": compare(common_slots, venues),
            "complete_prompt_sensitivity": compare(complete, venues),
            "detection_common_prompts": detection(common, grouped, venues),
            "citation_audit_all_slots": all_prose, "source_coverage": source, "per_prompt": per_prompt,
            "provider": data["provider"]["collection"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    page = parser.add_mutually_exclusive_group()
    page.add_argument("--verify", action="store_true")
    page.add_argument("--write", action="store_true")
    args = parser.parse_args()
    result = json.dumps(run(fresh.load(HERE / "diagnostics.json")), default=float, indent=2, allow_nan=False) + "\n"
    if args.verify:
        assert (HERE / "results.json").read_text() == result, "Replay differs from archived scores"
        print("Verified public replay and exact PR #35 baseline regression")
    elif args.write:
        (HERE / "results.json").write_text(result)
    else:
        print(result, end="")

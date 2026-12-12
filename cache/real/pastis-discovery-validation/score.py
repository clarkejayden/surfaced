"""Offline paired scorer for the preregistered discovery experiment."""
from collections import Counter
from datetime import datetime, timezone
from fractions import Fraction
from hashlib import sha256
import importlib.util
import json
import sys
from pathlib import Path
from random import Random
from statistics import mean

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("fixed_history", HERE.parent / "pastis-fresh-validation/score.py")
prior_study = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prior_study)
load = prior_study.load
ARMS = ("google", "baseline", "candidate")
MODELS = ("baseline_raw", "candidate_raw", "baseline_calibrated",
          "candidate_calibrated", "history", "always_absent")
REGIONS = {"pastis": ["pastis"], "panel": load(HERE.parent / "pastis-replication/panel-ids.json",
    "000a5f5bfca6c5a5ec867bbab2a62020ea0fe00a42b8353fdcd8507e2e99ff7f")}
HISTORY_MANIFESTS = {
    "pastis-organic/fresh-prompts.json": "ed750ba7fcba2950f78d6959b7b3eab0b78d163fa91579770fe65d3e49fb642d",
    "pastis-replication/prompts.json": "1bb6744680c715ee5d2373db55b5cbeb9b658af97d3dd3612ec37cc88c68a316",
}


def run_rate(rows, venue):
    return Fraction(sum(venue in row for row in rows), len(rows))


def classify(prompt, slots, prior, required, common_slots):
    if common_slots:
        slots = [row for row in slots if all(row[arm]["status"] == "ok" for arm in required)]
    scorable = {arm: [set(row[arm]["mentions"]) for row in slots if row[arm]["status"] == "ok"] for arm in required}
    if not all(scorable.values()):
        return None
    forecast = {}
    observed = {}
    for venue, history in prior.items():
        observed[venue] = run_rate(scorable["google"], venue)
        forecast[venue] = {"history": history, "always_absent": Fraction(0)}
        for arm in ("baseline", "candidate"):
            if arm in scorable:
                rate = run_rate(scorable[arm], venue)
                forecast[venue][arm+"_raw"] = rate
                forecast[venue][arm+"_calibrated"] = (rate + history) / 2
    return {"prompt": prompt["id"], "intent": prompt["intent"], "runs": {arm: len(v) for arm, v in scorable.items()},
            "observed": observed, "forecast": forecast}


def loss(question, venues, model):
    gaps, briers = [], []
    for venue in venues:
        rate = question["observed"][venue]
        prediction = question["forecast"][venue][model]
        gaps.append(prediction-rate)
        briers.append(rate*(1-prediction)**2+(1-rate)*prediction**2)
    return {"bias_pp": 100*mean(gaps), "mae_pp": 100*mean(map(abs, gaps)), "brier": mean(briers)}


def interval(draws):
    ordered = sorted(draws)
    return [ordered[int((len(ordered)-1)*q)] for q in (.05, .95)]


def compare_losses(items, draws):
    if not items:
        return None
    return {"delta": mean(items), "ci90": interval([mean(items[i] for i in draw) for draw in draws])}


def analyze(questions, arms, bootstrap=False):
    models = [model for model in MODELS if model in ("history","always_absent") or model.split("_")[0] in arms]
    report = {"questions": len(questions), "runs_on_those_questions": {
        arm: sum(q["runs"][arm] for q in questions) for arm in ("google", *arms)}}
    if not questions:
        return {**report, "metrics": None, "tost": None, "paired_loss_deltas": None}
    metrics = {}
    rng = Random(19)
    draws = [[rng.randrange(len(questions)) for _ in questions] for _ in range(10_000)] if bootstrap else []
    deltas = {}
    for region, venues in REGIONS.items():
        losses = {model: [loss(q, venues, model) for q in questions] for model in models}
        metrics[region] = {model: {key: mean(row[key] for row in items) for key in items[0]}
                           for model, items in losses.items()}
        if bootstrap:
            deltas[region] = {
                kind: {metric: compare_losses([
                    float(c[metric]-b[metric]) for b, c in zip(losses["baseline_"+kind], losses["candidate_"+kind])
                ], draws) for metric in ("brier", "mae_pp")} for kind in ("raw", "calibrated")}
    tost = {}
    for model in models:
        if model in ("history", "always_absent"):
            continue
        gaps = [100*(q["forecast"]["pastis"][model]-q["observed"]["pastis"]) for q in questions]
        tost[model] = prior_study.original_gate.equivalence(gaps) if len(set(gaps)) >= 2 else None
    return {**report, "metrics": metrics, "tost": tost, "paired_loss_deltas": deltas or None}


def detection(ids, grouped, venues, memberships):
    count = dict.fromkeys(("reference_positive", "reference_negative", "baseline_hits", "candidate_hits",
                          "baseline_false_inclusions", "candidate_false_inclusions"), 0)
    for identity in ids:
        google = [r["google"]["mentions"] for r in grouped[identity] if r["google"]["status"] == "ok"]
        if not google:
            continue
        for venue in venues:
            actual = any(venue in mentions for mentions in google)
            count["reference_positive" if actual else "reference_negative"] += 1
            for arm in ("baseline", "candidate"):
                if venue in memberships(identity, arm):
                    count[arm+("_hits" if actual else "_false_inclusions")] += 1
    return count


def analyze_packet(prompts, rows, sources, manifest):
    assert Counter(p["intent"] for p in prompts) == dict.fromkeys(
        ("date_night","cheap_eats","group_dinner","quick_lunch","drinks"),6)
    assert len({prior_study.normalized(p["text"]) for p in prompts}) == 30
    for path, digest in HISTORY_MANIFESTS.items():
        load(HERE.parent / path, digest)
    prior = prior_study.history_rates(REGIONS["panel"], prompts)
    expected = [(p["id"], i) for p in prompts for i in range(3)]
    assert [(r["prompt"], r["run"]) for r in rows] == expected
    for row in rows:
        for arm in ARMS:
            result = row[arm]
            assert result["status"] in prior_study.STATES
            assert len(set(result["mentions"])) == len(result["mentions"])
            assert set(result["mentions"]) <= set(REGIONS["panel"])
            assert result["status"] == "ok" or not result["mentions"]
    grouped = {p["id"]: rows[3*i:3*i+3] for i, p in enumerate(prompts)}
    source_index = {item["prompt"]:item for item in sources}
    assert set(source_index) == set(grouped)
    statuses = {arm: dict(Counter(r[arm]["status"] for r in rows)) for arm in ARMS}
    complete_ids = {key for key, slots in grouped.items() if all(
        row[arm]["status"] == "ok" for row in slots for arm in ARMS)}

    def questions(arms, common_slots=False, ids=None):
        return [q for p in prompts if ids is None or p["id"] in ids if
                (q := classify(p, grouped[p["id"]], prior[p["intent"]], ("google", *arms), common_slots)) is not None]

    common = questions(("baseline","candidate"))
    matched = [q["prompt"] for q in common]
    shared = analyze(common, ("baseline","candidate"), bootstrap=True)
    slot_common = questions(("baseline","candidate"), common_slots=True)
    standalone = {arm: analyze(questions((arm,)), (arm,)) for arm in ARMS[1:]}
    source_results = {subset: {region: detection(
        ids, grouped, venues, lambda key,arm: source_index[key][arm]["mentions"]
    ) for region, venues in REGIONS.items()} for subset, ids in [("all_reference", grouped), ("common", matched)]}
    raw_membership = lambda key, arm: {v for r in grouped[key] if r[arm]["status"] == "ok" for v in r[arm]["mentions"]}
    hits = detection(matched, grouped, ["pastis"], raw_membership)
    all_hits = detection(grouped, grouped, ["pastis"], raw_membership)
    standalone_detection = {}
    for arm in ARMS[1:]:
        ids = [key for key, slots in grouped.items() if any(r[arm]["status"] == "ok" for r in slots)]
        result = detection(ids, grouped, ["pastis"], raw_membership)
        standalone_detection[arm] = {
            "reference_positive": result["reference_positive"], "reference_negative": result["reference_negative"],
            "hits": result[arm+"_hits"], "false_positives": result[arm+"_false_inclusions"],
            "reference_positive_without_scorable_model": all_hits["reference_positive"]-result["reference_positive"],
            "reference_negative_without_scorable_model": all_hits["reference_negative"]-result["reference_negative"],
        }
    positive_with_source = {
        arm: dict(Counter(
            ("named_in_sources" if "pastis" in source_index[key][arm]["mentions"] else "absent_from_sources")
            + ("_and_detected" if "pastis" in raw_membership(key,arm) else "_and_missed")
            for key in matched if "pastis" in raw_membership(key,"google")
        )) for arm in ARMS[1:]
    }
    scored_source = source_results["all_reference"]["pastis"]
    tost = (shared["tost"] or {}).get("candidate_calibrated")
    costs = shared["metrics"]
    gates = {
        "candidate_calibrated_equivalence": bool(tost and tost["establishes_equivalence"]),
        "coverage": len(common) >= 29 and all(statuses[arm].get("ok",0) >= 86 for arm in ARMS),
        "reader_coverage_nondecreasing": statuses["candidate"].get("ok",0) >= statuses["baseline"].get("ok",0),
        "common_raw_detection": hits["reference_positive"] > 0 and hits["candidate_hits"] >= hits["baseline_hits"]+2
        and hits["candidate_false_inclusions"] <= hits["baseline_false_inclusions"]+1,
        "pastis_source_detection": scored_source["reference_positive"] > 0 and scored_source["candidate_hits"] >= scored_source["baseline_hits"]+2
        and scored_source["candidate_false_inclusions"] <= scored_source["baseline_false_inclusions"]+1,
        "paired_losses_nondegrading": costs is not None and all(
            costs[region]["candidate_"+kind][metric] <= costs[region]["baseline_"+kind][metric]
            for region in REGIONS for kind in ("raw","calibrated") for metric in ("brier","mae_pp")),
        "calibrated_brier_against_simple_benchmarks": costs is not None and all(
            costs[region]["candidate_calibrated"]["brier"] <=
            min(costs[region][model]["brier"] for model in ("history","always_absent")) for region in REGIONS),
        "enriched_detection_n": all_hits["reference_positive"] >= 30,
    }
    google_texts = {p["id"]: len({s["google"]["text_sha256"] for s in manifest["slots"]
                                  if s["prompt"] == p["id"] and s["google"]["status"] == "ok"})
                    for p in prompts}
    return {
        "planned_questions": len(prompts), "planned_runs_per_arm": len(rows), "status_counts": statuses,
        "status_reasons": {arm: dict(Counter(slot[arm]["reason"] for slot in manifest["slots"])) for arm in ARMS},
        "coverage_by_intent": {intent: {arm: sum(r[arm]["status"] == "ok"
            for p in prompts if p["intent"] == intent for r in grouped[p["id"]]) for arm in ARMS}
            for intent in sorted(prior)},
        "scorable_questions_per_arm": {arm: sum(any(r[arm]["status"]=="ok" for r in slots)
                                               for slots in grouped.values()) for arm in ARMS},
        "mention_slots": {arm: sum("pastis" in r[arm]["mentions"] for r in rows) for arm in ARMS},
        "model_panel_mention_support": {arm: {
            "named": sum(len(r[arm]["mentions"]) for r in rows),
            "source_named": sum(len(set(r[arm]["mentions"]) & set(source_index[r["prompt"]][arm]["mentions"])) for r in rows),
        } for arm in ARMS[1:]},
        "paired_common_questions": shared,
        "paired_common_slots": analyze(slot_common,("baseline","candidate"), bootstrap=True),
        "complete_cases": analyze(questions(("baseline","candidate"), ids=complete_ids),
                                  ("baseline","candidate"), bootstrap=True),
        "standalone": standalone,
        "pastis_raw_detection_common": hits, "pastis_raw_detection_standalone": standalone_detection,
        "pastis_raw_detection_all_reference_lower_bound": all_hits,
        "pastis_positive_prompts_excluded_from_common": all_hits["reference_positive"]-hits["reference_positive"],
        "deterministic_source_detection": source_results,
        "pastis_positive_prompt_source_reader_breakdown_common": positive_with_source,
        "google_distinct_visible_texts_per_prompt": google_texts,
        "applied_supplement_questions": sum(item["candidate"]["count"]>item["baseline"]["count"] for item in sources),
        "applied_supplement_sources": sum(item["candidate"]["count"]-item["baseline"]["count"] for item in sources),
        "gates": gates, "promote": all(gates.values()),
        "per_prompt": [{**q, "observed":q["observed"]["pastis"], "forecast":q["forecast"]["pastis"]} for q in common],
    }


def score():
    prompts = load(HERE / "prompts.json", "0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41")
    assert sha256((HERE/"protocol.md").read_bytes()).hexdigest() == "2be5abf9c7f3d48614cbaf24e13e56a289160efab3357ed4b3ae098eb4fa53ba"
    manifest = load(HERE/"collection-manifest.json")
    observations = load(HERE/"observations.json", manifest["observations_sha256"])
    sources = load(HERE/"source-check.json", manifest["sources_sha256"])
    predictions = load(HERE/"calibrated-predictions.json",
                       manifest["forecast_seal"]["artifacts"]["calibrated-predictions.json"])
    priors = prior_study.history_rates(REGIONS["panel"], prompts)
    assert predictions == predictions_from_labels(prompts, observations, priors)
    return analyze_packet(prompts, observations, sources, manifest)


def predictions_from_labels(prompts, labels, prior):
    assert [(r["prompt"],r["run"]) for r in labels] == [(p["id"], i) for p in prompts for i in range(3)]
    forecasts = []
    for i, prompt in enumerate(prompts):
        model = {}
        for arm in ARMS[1:]:
            rows = [r[arm]["mentions"] for r in labels[3*i:3*i+3] if r[arm]["status"] == "ok"]
            scores = {}
            for venue in REGIONS["panel"] if rows else []:
                rate = run_rate(rows, venue)
                scores[venue] = {"raw": str(rate), "calibrated": str((rate+prior[prompt["intent"]][venue])/2)}
            model[arm] = scores or None
        forecasts.append({"prompt":prompt["id"],"model":model})
    return forecasts


def freeze_forecast():
    raw = Path("cache/raw/pastis-discovery-validation")
    prompts = load(HERE / "prompts.json", "0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41")
    for path, digest in HISTORY_MANIFESTS.items():
        load(HERE.parent / path, digest)
    prior = prior_study.history_rates(REGIONS["panel"], prompts)
    assert (raw/"predictions-seal.json").is_file()
    forecasts = predictions_from_labels(prompts, load(raw/"model-labels.json"), prior)
    with (raw/"calibrated-predictions.json").open("x") as out:
        json.dump(forecasts,out,indent=2)
        out.write("\n")
    sealed = {"sealed_at":datetime.now(timezone.utc).isoformat(), "artifacts":{
        name:sha256((raw/name).read_bytes()).hexdigest()
        for name in ("predictions-seal.json","model-labels.json","calibrated-predictions.json")}}
    with (raw/"forecast-seal.json").open("x") as out:
        json.dump(sealed,out,indent=2)
        out.write("\n")
    print("Sealed both arms' raw and calibrated forecasts for 30 planned questions")


if __name__ == "__main__":
    if sys.argv[1:] == ["freeze-forecast"]:
        freeze_forecast()
    else:
        print(json.dumps(score(), default=float, indent=2, allow_nan=False))

"""Keyless replay. The original scorer owns losses, calibration, TOST and denominators."""
from collections import Counter
from datetime import datetime
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from random import Random
from statistics import mean
import sys

HERE = Path(__file__).resolve().parent
ORIGINAL = HERE.parent / "pastis-discovery-validation"
spec = importlib.util.spec_from_file_location("discovery_scorer", ORIGINAL / "score.py")
original = importlib.util.module_from_spec(spec)
spec.loader.exec_module(original)
load = original.load


def hash_file(path):
    return sha256(path.read_bytes()).hexdigest()


def timestamp(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def verify_inputs(directory):
    manifest_path = directory / "collection-manifest.json"
    manifest = load(manifest_path)
    rows = load(directory / "observations.json", manifest["observations_sha256"])
    sources = load(directory / "source-check.json", manifest["sources_sha256"])
    manifest_slots = manifest["slots"]
    assert len(rows) == len(manifest_slots) == 90
    assert len(sources) == 30
    for row, slot in zip(rows, manifest_slots):
        assert (row["prompt"], row["run"]) == (slot["prompt"], slot["run"])
        for arm in ("baseline", "google"):
            assert row[arm]["status"] == slot[arm]["status"]
    return manifest, rows, sources, hash_file(manifest_path)


def detection_deltas(questions, venues):
    """Each entry is a question's Google/baseline/treatment memberships."""
    if not questions:
        return None
    rng = Random(19)
    draws = [[rng.randrange(len(questions)) for _ in questions] for _ in range(10_000)]
    output = {}
    for positive in (True, False):
        stat = "positive" if positive else "negative"
        cluster = []
        transitions = Counter()
        for google, baseline, candidate in questions:
            eligible = {v for v in venues if (v in google) == positive}
            gained = len((candidate - baseline) & eligible)
            lost = len((baseline - candidate) & eligible)
            transitions.update(denominator=len(eligible), gained=gained, lost=lost,
                               baseline=len(eligible & baseline), candidate=len(eligible & candidate))
            cluster.append((len(eligible), gained - lost))
        samples = []
        for draw in draws:
            denom = sum(cluster[i][0] for i in draw)
            if denom:
                samples.append(100 * sum(cluster[i][1] for i in draw) / denom)
        output[stat] = {**transitions,
                        "delta_pp": 100*(transitions["gained"]-transitions["lost"])/transitions["denominator"]
                        if transitions["denominator"] else None,
                        "delta_ci90_pp": original.interval(samples) if samples else None,
                        "bootstrap_draws_with_denominator": len(samples)}
    return output


def memberships(slots, arm):
    return {name for row in slots if row[arm]["status"] == "ok" for name in row[arm]["mentions"]}


def diagnostic_groups(rows, sources):
    source_index = {item["prompt"]: item for item in sources}
    result = {"sources_all_reference": [], "sources_on_common_questions": [],
              "raw_on_common_questions": [], "raw_on_common_slots": []}
    for i in range(0, len(rows), 3):
        slots = rows[i:i+3]
        source = source_index[slots[0]["prompt"]]
        google = memberships(slots, "google")
        source_sets = (google, set(source["baseline"]["mentions"]), set(source["candidate"]["mentions"]))
        if any(row["google"]["status"] == "ok" for row in slots):
            result["sources_all_reference"].append(source_sets)
        common = all(any(row[arm]["status"] == "ok" for row in slots) for arm in original.ARMS)
        if common:
            result["sources_on_common_questions"].append(source_sets)
            result["raw_on_common_questions"].append(tuple(memberships(slots, arm) for arm in original.ARMS))
        pairs = [row for row in slots if all(row[arm]["status"] == "ok" for arm in original.ARMS)]
        if pairs:
            result["raw_on_common_slots"].append(tuple(memberships(pairs, arm) for arm in original.ARMS))
    return result


def score(discovery_packet=ORIGINAL):
    receipt = load(HERE / "receipt.json")
    assert timestamp(receipt["treatment"]["sealedAt"]) <= timestamp(receipt["predictionSealedAt"])
    assert timestamp(receipt["predictionSealedAt"]) <= timestamp(receipt["exportedAt"])
    for path, digest in receipt["implementation"].items():
        assert hash_file(HERE.parents[2] / path) == digest
    labels = load(HERE / "labels.json", receipt["labelsSha"])
    prompts = load(ORIGINAL / "prompts.json", "0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41")
    manifest, rows, source_rows, manifest_sha = verify_inputs(discovery_packet)
    if receipt["ownerSealSha"] is not None:
        assert receipt["ownerSealSha"] == manifest["predictions_seal_sha256"]
    assert receipt["treatment"]["baselineSha"] == manifest["predictions_seal"]["artifacts"]["frozen.json"]
    assert [(row["prompt"], row["run"]) for row in rows] == [(p["id"], run) for p in prompts for run in range(3)]
    assert sum(item["changed"] for item in labels["slots"]) == receipt["treatment"]["changedSlots"]
    assert len(labels["sources"]) == len(prompts)
    assert len(labels["slots"]) == len(rows)
    generation = receipt["generation"]
    generated = receipt["disposition"] == "generated"
    if generated:
        assert sum(item["attempts"] for item in labels["slots"]) == generation["requests"]
        assert sum(max(item["attempts"]-1, 0) for item in labels["slots"]) == generation["retries"]
        dispositions = Counter(item["disposition"] for item in labels["slots"])
        assert dispositions["new"] == generation["new"]
        assert dispositions["reuse"] == generation["reused"]
    candidate_rows = []
    slots = []
    for row, timing, label in zip(rows, manifest["slots"], labels["slots"]):
        if generated:
            candidate = {"status": label["status"], "mentions": label["mentions"]}
            if not label["changed"]:
                assert candidate == row["baseline"]
            else:
                assert label["disposition"] in ("new", "stopped")
            reason = label["reason"]
        else:
            candidate = {"status": "missing", "mentions": []}
            reason = "below_threshold"
        candidate_rows.append({**row, "candidate": candidate})
        slots.append({**timing, "candidate": {"reason": reason}})
    source_input = []
    for row, (baseline, candidate), prompt in zip(source_rows, labels["sources"], prompts):
        assert row["prompt"] == prompt["id"]
        assert row["baseline"] == baseline
        assert set(baseline["mentions"]) <= set(candidate["mentions"]) <= set(original.REGIONS["panel"])
        assert baseline["count"] <= candidate["count"]
        source_input.append({"prompt": row["prompt"], "baseline": baseline, "candidate": candidate})
    report = original.analyze_packet(prompts, candidate_rows, source_input, {**manifest, "slots": slots})
    # Original scorer counts only source-list growth, so extensions come from the treatment seal.
    report.pop("applied_supplement_questions")
    report.pop("applied_supplement_sources")
    # No arm promotion decision is made by this exploratory replay.
    report.pop("promote")
    report.pop("gates")
    # Do not publish prompt IDs in this packet.
    report.pop("per_prompt")
    report.pop("google_distinct_visible_texts_per_prompt")
    groups = diagnostic_groups(candidate_rows, source_input)
    diagnostics = {subset: {region: detection_deltas(questions, venues)
                             for region, venues in original.REGIONS.items()}
                   for subset, questions in groups.items()}
    changed_questions = [candidate_rows[i:i+3] for i in range(0, len(rows), 3)
                         if labels["slots"][i]["changed"]]
    changed_attempts = [row for question in changed_questions for row in question]
    differences = {
        "changed_question_reference_positive_pastis": sum(
            "pastis" in memberships(question, "google") for question in changed_questions),
        "changed_question_reference_positive_panel_pairs": sum(
            len(memberships(question, "google")) for question in changed_questions),
        "changed_question_model_panel_pairs": {
            arm: sum(len(memberships(question, arm)) for question in changed_questions)
            for arm in ("baseline", "candidate")},
        "changed_slot_status_transitions": dict(Counter(
            row["baseline"]["status"] + "_to_" + row["candidate"]["status"]
            for row in changed_attempts)),
        "shared_scorable_slots_with_different_panel_labels": sum(
            row["baseline"]["status"] == row["candidate"]["status"] == "ok" and
            set(row["baseline"]["mentions"]) != set(row["candidate"]["mentions"])
            for row in candidate_rows),
    } if generated else None
    attempts = [attempt for row in manifest["slots"] for attempt in row["google"]["attempts"]]
    starts = [timestamp(attempt["started_at"]) for attempt in attempts]
    finishes = [timestamp(attempt["captured_at"]) for attempt in attempts]
    treatment_seal = timestamp(receipt["treatment"]["sealedAt"])
    prediction_seal = timestamp(receipt["predictionSealedAt"])
    return {"discovery_manifest_sha256": manifest_sha,
            "original_observations_sha256": manifest["observations_sha256"],
            "original_sources_sha256": manifest["sources_sha256"],
            "treatment": receipt["treatment"], "generation": generation,
            "prediction_sealed_at": receipt["predictionSealedAt"],
            "reference_started_at": min(starts).isoformat() if starts else None,
            "reference_last_captured_at": max(finishes).isoformat() if finishes else None,
            "reference_attempts_before_treatment_seal": sum(start < treatment_seal for start in starts),
            "reference_attempts_before_prediction_seal": sum(start < prediction_seal for start in starts),
            "scoring": report if generated else None, "input_differences": differences,
            "diagnostics": diagnostics if generated else {"sources_all_reference": diagnostics["sources_all_reference"]}}


if __name__ == "__main__":
    print(json.dumps(score(Path(sys.argv[1])) if len(sys.argv) == 2 else score(),
                     default=float, indent=2, allow_nan=False))

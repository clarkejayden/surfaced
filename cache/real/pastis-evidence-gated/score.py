"""Export private gated answers as panel labels, or replay the public metrics."""
import argparse
from collections import Counter
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
replication = HERE.parent / "pastis-replication"
prior = HERE.parent / "pastis-places-paired"
spec = importlib.util.spec_from_file_location("paired_score", prior / "score.py")
paired = importlib.util.module_from_spec(spec)
spec.loader.exec_module(paired)
MODEL_ARMS = ("baseline", "candidate", "gated")


def read(path):
    return json.loads(path.read_bytes())


def groups(rows, arms):
    out = {}
    for row in rows:
        if all(row[arm]["status"] == "ok" for arm in ("google", *arms)):
            out.setdefault(row["prompt"], []).append(row)
    return out


def history_rates(panel, prompts, holdout):
    reference_path = replication / "real.json"
    assert sha256(reference_path.read_bytes()).hexdigest() == read(replication / "reference-freeze.json")["real_sha256"]
    reference = [row for row in read(reference_path) if row["engine"] == "google_ai_mode" and paired.confirmed(row)]
    training = {}
    for row in reference:
        query = row["prompt"]
        if query not in holdout:
            training.setdefault(prompts[query]["intent"], []).append({"google": paired.label(row, panel)})
    return {intent: paired.rates(rows, "google", panel) for intent, rows in training.items()}


def compare(matched, panel, arms, prompts, history):
    counts = {q: len(group) for q, group in matched.items()}
    combined = [row for group in matched.values() for row in group]
    google_labels = {q: paired.positives(group, "google") for q, group in matched.items()}
    by_question = []
    for query, rows in matched.items():
        actual = paired.rates(rows, "google", panel)
        predicted = {arm: paired.rates(rows, arm, panel) for arm in arms}
        predicted["intent_history"] = history[prompts[query]["intent"]]
        by_question.append({
            "prompt": query, "matched_slots": len(rows),
            "mae": {arm: mean(abs(rates[v] - actual[v]) for v in panel) for arm, rates in predicted.items()},
            "brier": {arm: mean((rates[v] - (v in row["google"]["mentions"])) ** 2
                                for row in rows for v in panel) for arm, rates in predicted.items()},
        })
    average = {
        metric: {arm: mean(row[metric][arm] for row in by_question) if by_question else None
                 for arm in (*arms, "intent_history")}
        for metric in ("mae", "brier")
    }
    # Validate the MAE against PR #24's implementation on the exact same paired rows.
    if matched:
        for arm in arms:
            renamed = {q: [{**row, "candidate": row[arm]} for row in rows] for q, rows in matched.items()}
            published_mae = paired.accuracy(renamed, panel)["panel_mean_absolute_error"]["candidate"]
            assert abs(published_mae - average["mae"][arm]) < 1e-12

    return {
        "matched_slots": len(combined), "questions": len(matched),
        "question_venue_cells": len(matched) * len(panel),
        "binary_reference_observations": len(combined) * len(panel),
        "google_panel_positive_runs": sum(len(row["google"]["mentions"]) for row in combined),
        "slots_by_question": counts, **average,
        "gated_minus_raw_mae": average["mae"]["gated"] - average["mae"]["baseline"] if matched else None,
        "pastis_run_mentions": {arm: [sum("pastis" in row[arm]["mentions"] for row in combined), len(combined)]
                                for arm in ("google", *arms)},
        "pastis_question_inclusion": {
            arm: paired.inclusion(
                ["pastis" in google_labels[q] for q in matched],
                ["pastis" in paired.positives(rows, arm) for rows in matched.values()],
            ) for arm in arms
        },
        "per_question": by_question,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path)
    args = parser.parse_args()
    panel = read(replication / "panel-ids.json")
    assert len(panel) == len(set(panel)) == 11
    prompts = {row["id"]: row for row in read(replication / "prompts.json")}
    controls = read(prior / "observations.json")["rows"]
    keys = paired.index(controls)
    query_ids = list(dict.fromkeys(row["prompt"] for row in controls))
    assert len(keys) == 30 and len(query_ids) == 10
    path = HERE / "observations.json"
    retrieval_path = HERE / "retrieval.json"
    retrieval = read(retrieval_path)
    changed = {item["query"] for item in retrieval["candidates"] if item.get("source_sha256")}
    if args.export:
        live = read(args.export)
        assert sha256(retrieval_path.read_bytes()).hexdigest() == live["manifest"]["retrieval_sha256"]
        gated = paired.index(live["gated"])
        assert set(gated) == set(keys) and set(live["changed"]) == changed
        obs = {
            "generation": live["manifest"], "new_claude_attempts": live["requests"],
            "rows": [dict(prompt=query, run=run, gated=paired.label(gated[query, run], panel)) for query, run in keys],
        }
        path.write_text(json.dumps(obs, indent=2) + "\n")
    else:
        obs = read(path)
    assert sha256(retrieval_path.read_bytes()).hexdigest() == obs["generation"]["retrieval_sha256"]
    gated = paired.index(obs["rows"])
    assert set(gated) == set(keys) and obs["new_claude_attempts"] <= 3 * len(changed)
    rows = [{**row, **gated[key]} for key, row in keys.items()]
    assert all(row["gated"] == row["baseline"] for row in rows if row["prompt"] not in changed)
    history = history_rates(panel, prompts, set(query_ids))
    common = groups(rows, MODEL_ARMS)
    pair = groups(rows, ("baseline", "gated"))
    complete = {q: group for q, group in common.items() if len(group) == 3}
    candidates = retrieval["candidates"]
    eligible = {r["url"] for r in candidates if r["url"]}
    fetched = {r["url"] for r in candidates if r["acquisition"] == "ok"}
    useful = {r["url"] for r in candidates if r.get("source_sha256")}
    result = {
        "planned_slots_per_arm": len(keys), "cached_control_slots": 2 * len(keys),
        "changed_queries": [q for q in query_ids if q in changed],
        "changed_slots": 3 * len(changed), "gated_slots_reusing_raw": len(keys) - 3 * len(changed),
        "new_claude_attempts": obs["new_claude_attempts"],
        "acquisition": {
            "planned_unique_urls": len(eligible), "persisted_fetches": retrieval["persisted_fetches"],
            "earlier_unpersisted_attempts": retrieval["earlier_unpersisted_attempts"],
            "fetched_unique_urls": len(fetched), "useful_unique_urls": len(useful),
            "accepted_page_query_instances": sum(bool(r.get("source_sha256")) for r in candidates),
            "page_query_instances_by_status": dict(sorted(Counter(r["acquisition"] for r in candidates).items())),
        },
        "statuses": {arm: dict(sorted(Counter(row[arm]["status"] for row in rows).items()))
                     for arm in ("google", *MODEL_ARMS)},
        "pastis_run_mentions_all_confirmed": {
            arm: [sum("pastis" in row[arm]["mentions"] for row in rows), sum(row[arm]["status"] == "ok" for row in rows)]
            for arm in ("google", *MODEL_ARMS)
        },
        "pastis_google_positive_slots_full": [[row["prompt"], row["run"]] for row in rows
                                              if "pastis" in row["google"]["mentions"]],
        "all_arm_match": compare(common, panel, MODEL_ARMS, prompts, history),
        "raw_gated_match": compare(pair, panel, ("baseline", "gated"), prompts, history),
        "complete_question_match": compare(complete, panel, MODEL_ARMS, prompts, history),
        "changed_question_match": compare({q: group for q, group in common.items() if q in changed},
                                          panel, MODEL_ARMS, prompts, history),
    }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()

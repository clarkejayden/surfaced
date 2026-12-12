"""Reduce private rows to labels, then score or replay from the public labels."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
REPLICATION = HERE.parent / "pastis-replication"
ARMS = ("google", "baseline", "candidate")
PASTIS = "pastis"


def read(path):
    return json.loads(path.read_text())


def confirmed(row):
    return row["status"] == "ok" and bool(row["raw_text"].strip())


def index(rows):
    rows = list(rows)
    indexed = {(row["prompt"], row["run"]): row for row in rows}
    assert len(rows) == len(indexed), "Duplicate prompt/run"
    return indexed


def label(row, panel):
    if row is None:
        return {"status": "missing", "mentions": []}
    status = "ok" if confirmed(row) else row["status"]
    assert status != "ok" or confirmed(row)
    return {
        "status": status,
        "mentions": sorted(set(panel) & set(row["businesses_mentioned_in_order"])) if status == "ok" else [],
    }


def export(path, queries, panel):
    reference = REPLICATION / "real.json"
    assert sha256(reference.read_bytes()).hexdigest() == read(REPLICATION / "reference-freeze.json")["real_sha256"]
    google = index(row for row in read(reference) if row["engine"] == "google_ai_mode")
    live = read(path)
    baseline, candidate = (index(live[arm]) for arm in ARMS[1:])
    assert live["requests"] <= 2 * len(queries) * 3
    return {
        "claude_requests": live["requests"],
        "rows": [
            {
                "prompt": query, "run": run,
                **{arm: label(records.get((query, run)), panel)
                   for arm, records in zip(ARMS, (google, baseline, candidate))},
            }
            for query in queries for run in range(3)
        ],
    }


def positives(rows, arm):
    return {venue for row in rows for venue in row[arm]["mentions"]}


def inclusion(actual, predicted):
    assert len(actual) == len(predicted)
    counts = Counter(zip(actual, predicted))
    return {
        "positive_recall": [counts[True, True], counts[True, True] + counts[True, False]],
        "false_inclusion": [counts[False, True], counts[False, True] + counts[False, False]],
    }


def rates(rows, arm, panel):
    return {venue: sum(venue in row[arm]["mentions"] for row in rows) / len(rows) for venue in panel}


def accuracy(groups, panel):
    rates_by_query = {
        query: {arm: rates(rows, arm, panel) for arm in ARMS}
        for query, rows in groups.items()
    }
    errors = {
        arm: {
            venue: mean(abs(rate[arm][venue] - rate["google"][venue]) for rate in rates_by_query.values())
            for venue in panel
        } if groups else {}
        for arm in ARMS[1:]
    }
    overall = {arm: mean(values.values()) if values else None for arm, values in errors.items()}
    aligned = [row for rows in groups.values() for row in rows]
    return {
        "questions": len(groups),
        "run_triples": len(aligned),
        "per_question": [
            {"prompt": query, "run_triples": len(groups[query]), "rates": values}
            for query, values in rates_by_query.items()
        ],
        "panel_mean_absolute_error": overall,
        "candidate_minus_baseline": overall["candidate"] - overall["baseline"] if groups else None,
        "per_venue_mean_absolute_error": errors,
        "pastis_mention_runs": {
            arm: [sum(PASTIS in row[arm]["mentions"] for row in aligned), len(aligned)] for arm in ARMS
        },
        "pastis_prompt_inclusion": {
            arm: inclusion(
                [PASTIS in positives(rows, "google") for rows in groups.values()],
                [PASTIS in positives(rows, arm) for rows in groups.values()],
            )
            for arm in ARMS[1:]
        },
    }


def analyze(observations, retrieval, panel):
    queries = {item["prompt"]: item for item in retrieval}
    rows = observations["rows"]
    assert len(rows) == 3 * len(queries)
    by_key = index(rows)
    by_question = {query: [by_key[query, run] for run in range(3)] for query in queries}
    matched = {}
    for query, group in by_question.items():
        common = [row for row in group if all(row[arm]["status"] == "ok" for arm in ARMS)]
        if common:
            matched[query] = common

    covered = [q for q, group in by_question.items() if any(row["google"]["status"] == "ok" for row in group)]
    source_accuracy = {}
    for arm in ARMS[1:]:
        actual = {q: positives(by_question[q], "google") for q in covered}
        predicted = {q: set(queries[q][arm + "_mentions"]) for q in covered}
        source_accuracy[arm] = {
            "pastis": inclusion([PASTIS in actual[q] for q in covered], [PASTIS in predicted[q] for q in covered]),
            "panel": inclusion(
                [v in actual[q] for q in covered for v in panel],
                [v in predicted[q] for q in covered for v in panel],
            ),
        }

    return {
        "planned_per_arm": len(rows),
        "claude_requests": observations["claude_requests"],
        "status_counts": {arm: dict(sorted(Counter(row[arm]["status"] for row in rows).items())) for arm in ARMS},
        "pastis_mention_runs_all_confirmed": {
            arm: [sum(PASTIS in row[arm]["mentions"] for row in rows), sum(row[arm]["status"] == "ok" for row in rows)]
            for arm in ARMS
        },
        "reference_pastis_positive_questions": [q for q in covered if PASTIS in positives(by_question[q], "google")],
        "pastis_prompt_inclusion_full_reference": {
            arm: inclusion(
                [PASTIS in positives(by_question[q], "google") for q in matched],
                [PASTIS in positives(group, arm) for group in matched.values()],
            )
            for arm in ARMS[1:]
        },
        "matched_runs_by_question": {query: len(matched.get(query, [])) for query in queries},
        "matched_accuracy": accuracy(matched, panel),
        "complete_question_sensitivity": accuracy({q: group for q, group in matched.items() if len(group) == 3}, panel),
        "source_inclusion": source_accuracy,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path, help="Private live.json to reduce into checked-in panel labels")
    args = parser.parse_args()
    panel = read(REPLICATION / "panel-ids.json")
    retrieval = read(HERE / "retrieval.json")["queries"]
    assert len(panel) == len(set(panel)) == 11
    assert len(retrieval) == 10
    path = HERE / "observations.json"
    if args.export:
        observations = export(args.export, [item["prompt"] for item in retrieval], panel)
        path.write_text(json.dumps(observations, indent=2) + "\n")
    else:
        observations = read(path)
    print(json.dumps(analyze(observations, retrieval, panel), indent=2))


if __name__ == "__main__":
    main()

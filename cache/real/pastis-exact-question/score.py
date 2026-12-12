"""Score sealed evidence labels against existing Google and Haiku observations."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
OBS = {"fresh-validation": ("haiku", "33eeded269773e551c8bb10759779a83122903524f109bdd1ab709337fd8a21d"),
       "discovery-validation": ("baseline", "1801733c5f8ecabb7db178f50d6d52ccf68e1f15d7de9cccef3b841b4352b78f")}


def read(path, digest=None):
    data = path.read_bytes()
    if digest:
        assert sha256(data).hexdigest() == digest, path.name
    return json.loads(data)


def observed(runs):
    ok = [r for r in runs if r and r["status"] == "ok"]
    return set().union(*(r["mentions"] for r in ok)) if ok else None


def join(packet):
    records = []
    for cohort, (arm, digest) in OBS.items():
        rows = read(HERE.parent / ("pastis-" + cohort) / "observations.json", digest)
        slots = {(r["prompt"], r["run"]): r for r in rows}
        qs = [q for q in packet["questions"] if q["cohort"] == cohort]
        assert len(qs) == 30 and len({q["id"] for q in qs}) == 30
        assert set(slots) == {(q["id"], run) for q in qs for run in range(3)} and len(rows) == len(slots)
        for q in qs:
            group = [slots[q["id"], r] for r in range(3)]
            google = [r["google"] for r in group]
            baseline = [r[arm] for r in group]
            candidate = q["replay"]
            assert len(candidate) == 3
            if q["same"]:
                for cached, original in zip(candidate, baseline):
                    if cached:
                        assert cached["status"] == original["status"] and set(cached["mentions"]) == set(original["mentions"])
                candidate = baseline  # Identical ordered URL/text, same question, generator and shuffles.
            records.append(dict(q, ref=observed(google), googleRuns=google, baselineRuns=baseline, candidateRuns=candidate))
    return records


def detection(records, venues, before, after):
    stats = dict(positive=0, negative=0, baseTP=0, baseFP=0, armTP=0, armFP=0,
                 gainedTP=0, lostTP=0, gainedFP=0, lostFP=0)
    for q in records:
        if q["ref"] is None:
            continue
        b, a = before(q), after(q)
        if b is None or a is None:
            continue
        for v in venues:
            positive, prev, next_ = v in q["ref"], v in b, v in a
            label = "TP" if positive else "FP"
            stats["positive" if positive else "negative"] += 1
            stats["base" + label] += prev
            stats["arm" + label] += next_
            stats["gained" + label] += next_ and not prev
            stats["lost" + label] += prev and not next_
    return stats


def spend_gate(target, panel, bound_gains, per_cohort):
    return {
        "positive_and_negative_target_in_each_cohort": all(t["positive"] and t["negative"] for t in per_cohort),
        "bound_target_gain": bound_gains - target["lostTP"] >= 1,
        "no_lost_target_positive": target["lostTP"] == 0,
        "at_most_one_new_target_false_inclusion": target["gainedFP"] <= 1,
        "net_panel_positive_gain": panel["armTP"] > panel["baseTP"],
        "new_panel_false_inclusions_within_gain": panel["gainedFP"] <= panel["gainedTP"],
    }


def aggregate(rows, panel):
    def summarize(label):
        return {kind: detection(rows, venues, lambda q: q["baseline"], label)
                for kind, venues in (("target", ["pastis"]), ("panel", panel))}

    def counts(key):
        return dict(sorted(Counter(r["status"] if r else "missing" for q in rows for r in q[key]).items()))

    def planned(arm):
        def totals(k):
            c = Counter()
            for q in rows:
                c.update(q[arm][k])
            return dict(sorted(c.items()))
        return {k: totals(k) for k in ("statuses", "channelStatuses", "byteSources")}

    def measured(records):
        return {kind: detection(records, venues, lambda q: observed(q["baselineRuns"]), lambda q: observed(q["candidateRuns"]))
                for kind, venues in (("target", ["pastis"]), ("panel", panel))}

    standalone = {kind: detection(rows, venues, lambda q: observed(q["baselineRuns"]), lambda q: observed(q["baselineRuns"]))
                  for kind, venues in (("target", ["pastis"]), ("panel", panel))}
    bound = sum("pastis" in q["ref"] and "pastis" in q["candidate"] and "pastis" not in q["baseline"] and
                "pastis" in q["primary"]["bound"] for q in rows if q["ref"] is not None)
    return {
        "questions": len(rows), "ordinary_ok": sum(q["ordinaryOK"] for q in rows),
        "source_slots": sum(q["slots"] for q in rows), "baseline_page_characters": sum(q["budget"] for q in rows),
        "primary_page_characters": sum(q["used"] for q in rows),
        "primary_changed": sum(not q["same"] for q in rows), "original_plan_changed": sum(not q["originalSame"] for q in rows),
        "questions_with_zero_primary_page_bytes": sum(not q["primary"]["byteSources"] for q in rows),
        "questions_with_a_missing_primary_URL": sum("missing-bytes" in q["primary"]["statuses"] for q in rows),
        "primary_acquisition": planned("primary"), "original_plan_acquisition": planned("original"),
        "primary_sources": summarize(lambda q: q["candidate"]), "bound_target_gains": bound,
        "original_plan_sources": summarize(lambda q: q["originalPlan"]),
        "scaffold_sources": summarize(lambda q: q["scaffold"]),
        "primary_page_bound": summarize(lambda q: q["primary"]["bound"]),
        "original_page_bound": summarize(lambda q: q["original"]["bound"]),
        "primary_full_prose_lexical": summarize(lambda q: q["primary"]["eligibleFullProse"]),
        "original_full_prose_lexical": summarize(lambda q: q["original"]["eligibleFullProse"]),
        "exact_snippet_bound": summarize(lambda q: q["exactSnippetBound"]),
        "exact_snippet_passages": sum(q["exactSnippetCount"] for q in rows),
        "google_runs": counts("googleRuns"), "baseline_runs": counts("baselineRuns"), "primary_runs": counts("candidateRuns"),
        "baseline_scorable_questions": sum(observed(q["baselineRuns"]) is not None for q in rows),
        "primary_scorable_questions": sum(observed(q["candidateRuns"]) is not None for q in rows),
        "primary_render_cache_hits": sum(r is not None for q in rows for r in q["replay"]),
        "changed_render_cache_hits": sum(r is not None for q in rows if not q["same"] for r in q["replay"]),
        "actual_baseline": standalone, "actual_matched": measured(rows),
        "actual_matched_changed": measured([q for q in rows if not q["same"]]),
    }


def main():
    packet = read(HERE / "source-labels.json")
    panel = read(HERE.parent / "pastis-replication/panel-ids.json")
    assert panel == packet["panel"] and len(set(panel)) == 11 and "pastis" in panel
    all_rows = join(packet)
    if sys.argv[1:] == ["--landmark"]:
        # The panel includes Chelsea Market. Four original search questions use
        # that name as a geographic landmark. This sensitivity cannot affect the gate.
        named = {p["id"] for cohort in OBS for p in read(HERE.parent / ("pastis-" + cohort) / "prompts.json")
                 if "chelsea market" in p["text"].lower()}
        def compare(rows, venues):
            return detection(rows, venues, lambda q: q["baseline"], lambda q: q["candidate"])
        full = compare(all_rows, panel)
        excluded = compare([q for q in all_rows if q["id"] in named], ["chelsea_market"])
        print(json.dumps({"excluded_cells": len(named), "remaining": {k: v-excluded[k] for k, v in full.items()}}, indent=2))
        return
    cohorts = {k: aggregate([r for r in all_rows if r["cohort"] == k], panel) for k in OBS}
    pooled = aggregate(all_rows, panel)
    gate = spend_gate(pooled["primary_sources"]["target"], pooled["primary_sources"]["panel"], pooled["bound_target_gains"],
                      [g["primary_sources"]["target"] for g in cohorts.values()])
    result = {"source_labels_sha256": sha256((HERE / "source-labels.json").read_bytes()).hexdigest(),
              "cohorts": cohorts, "pooled": pooled, "gate": gate, "prospective_eligible": all(gate.values())}
    encoded = json.dumps(result, indent=2) + "\n"
    if sys.argv[1:] == ["--write"]:
        with (HERE / "results.json").open("x") as f:
            f.write(encoded)
    else:
        sys.stdout.write(encoded)


if __name__ == "__main__":
    main()

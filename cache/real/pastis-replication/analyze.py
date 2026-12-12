"""Score actual and simulated mentions by prompt. Standard library, Python 3.9+."""
import argparse
import json
import math
import random
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean, stdev

HERE = Path(__file__).resolve().parent
TARGET = "pastis"
DRAWS = 10000
SEED = 20261212


def read(path):
    return json.loads(path.read_text())


def load_batch(path, prompts_file):
    prompts = read(path / prompts_file)
    groups = {p["id"]: {"id": p["id"], "query": p["text"], "intent": p["intent"]} for p in prompts}
    if len(groups) != len(prompts):
        raise ValueError("Prompt IDs must be unique")
    status = {}
    for label in ("real", "simulated"):
        data = read(path / (label + ".json"))
        by_prompt = defaultdict(list)
        keys = set()
        for r in data:
            key = (r["prompt"], r["run"])
            if r["source"] != label or r["engine"] != "google_ai_mode" or key in keys or key[0] not in groups or key[1] not in (0, 1, 2):
                raise ValueError(f"Unexpected {label} record {key}")
            by_prompt[key[0]].append(r)
            keys.add(key)
        status[label] = dict(Counter(r["status"] for r in data))
        status[label]["missing"] = 3 * len(prompts) - len(data)
        for pid, group in groups.items():
            scored = [r for r in by_prompt[pid] if r["status"] == "ok"]
            group[label] = sum(TARGET in r["businesses_mentioned_in_order"] for r in scored)
            group[label + "_n"] = len(scored)
    return list(groups.values()), status


def fit(xs, ys):
    xm, ym = mean(xs), mean(ys)
    xx = sum((x - xm) ** 2 for x in xs)
    yy = sum((y - ym) ** 2 for y in ys)
    xy = sum((x - xm) * (y - ym) for x, y in zip(xs, ys))
    if xx < 1e-12:
        return None
    slope = xy / xx
    return {"slope": slope, "intercept": ym - slope * xm, "r2": xy ** 2 / (xx * yy) if yy > 1e-12 else None}


def paired(rows):
    return [r for r in rows if r["real_n"] and r["simulated_n"]]


def rates(rows, source):
    return [r[source] / r[source + "_n"] for r in rows]


def errors(xs, ys):
    gaps = [x - y for x, y in zip(xs, ys)]
    return {"bias_pp": 100 * mean(gaps), "mae_pp": 100 * mean(map(abs, gaps)),
            "rmse_pp": 100 * math.sqrt(mean(e * e for e in gaps)),
            "error_sd_pp": 100 * stdev(gaps) if len(gaps) >= 2 else None}


def interval(values):
    if not values:
        return None
    values.sort()
    def quantile(q):
        index = q * (len(values) - 1)
        frac = index - int(index)
        return values[int(index)] * (1 - frac) + values[math.ceil(index)] * frac
    return [quantile(.025), quantile(.975)]


def bootstrap(rows):
    rng = random.Random(SEED)
    strata = defaultdict(list)
    for r in rows:
        strata[r["intent"]].append((r["simulated"] / r["simulated_n"], r["real"] / r["real_n"]))
    bias, mae, slopes = [], [], []
    for _ in range(DRAWS):
        sample = [rng.choice(group) for group in strata.values() for _ in group]
        xx, yy = zip(*sample)
        gaps = [x - y for x, y in sample]
        bias.append(100 * mean(gaps))
        mae.append(100 * mean(map(abs, gaps)))
        line = fit(xx, yy)
        if line is not None:
            slopes.append(line["slope"])
    return {"draws": DRAWS, "bias_pp": interval(bias), "mae_pp": interval(mae),
            "slope": interval(slopes), "valid_slope_draws": len(slopes)}


def vote(yes, n):
    return (2 * yes > n) if 2 * yes != n else None


def summarize(all_rows, status, previous=None):
    rows = paired(all_rows)
    if not rows:
        raise ValueError("No scorable prompt pairs")
    xx, yy = rates(rows, "simulated"), rates(rows, "real")
    result = {"requested_prompts": len(all_rows), "matched_prompts": len(rows), "status": status,
              "fully_scored_prompts": sum(r["real_n"] == r["simulated_n"] == 3 for r in rows)}
    for s in ("real", "simulated"):
        result[s] = {"mentions": sum(r[s] for r in rows), "scored": sum(r[s + "_n"] for r in rows)}
    result.update(errors(xx, yy))
    result["fit"] = fit(xx, yy)
    result["bootstrap_95"] = bootstrap(rows)
    grid = Counter()
    for r in rows:
        pred, actual = vote(r["simulated"], r["simulated_n"]), vote(r["real"], r["real_n"])
        if pred is None or actual is None:
            grid["tied"] += 1
        else:
            key = ("true_positive" if actual else "false_positive") if pred else ("false_negative" if actual else "true_negative")
            grid[key] += 1
    counts = {k: grid[k] for k in ("true_positive", "false_positive", "true_negative", "false_negative", "tied")}
    total = len(rows) - grid["tied"]
    counts["accuracy"] = (grid["true_positive"] + grid["true_negative"]) / total if total else None
    counts["always_absent_accuracy"] = (grid["true_negative"] + grid["false_positive"]) / total if total else None
    result["majority"] = counts
    # A separate question-level diagnostic counts any mention in the scored repeats.
    observed_any = {r["id"] for r in rows if r["real"]}
    forecast_any = {r["id"] for r in rows if r["simulated"]}
    result["any_mention_questions"] = {"google": len(observed_any), "simulator": len(forecast_any),
                                       "both": len(observed_any & forecast_any), "google_only": len(observed_any - forecast_any),
                                       "simulator_only": len(forecast_any - observed_any)}
    rg = [r for r in all_rows if r["real_n"] >= 2]
    # Each real-positive/real-negative pair is one unordered discordant pair.
    discord = sum(r["real"] * (r["real_n"] - r["real"]) for r in rg)
    pairs = sum(math.comb(r["real_n"], 2) for r in rg)
    result["real_repeat_disagreement"] = {"discordant_pairs": discord, "possible_pairs": pairs, "rate": discord / pairs if pairs else None}
    full = [r for r in rows if r["real_n"] == r["simulated_n"] == 3]
    result["complete_case_error"] = errors(rates(full, "simulated"), rates(full, "real")) if full else None
    result["intent"] = {intent: {"matched": len(group), "simulated": mean(rates(group, "simulated")), "real": mean(rates(group, "real"))}
                        for intent in sorted({r["intent"] for r in rows})
                        for group in [[r for r in rows if r["intent"] == intent]]}
    if previous:
        old = paired(previous)
        line = fit(rates(old, "simulated"), rates(old, "real"))
        old_rate = sum(r["real"] for r in old) / sum(r["real_n"] for r in old)
        result["out_of_sample"] = {"prior_rate": old_rate, "prior_line": line, "constant_mae_pp": errors([old_rate] * len(rows), yy)["mae_pp"],
                                   "prior_line_mae_pp": errors([min(1, max(0, line["intercept"] + line["slope"] * x)) for x in xx], yy)["mae_pp"] if line else None}
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--prior-only", action="store_true", help="Print the historical test without loading replication outcomes.")
    args = p.parse_args()
    old, old_status = load_batch(HERE.parent / "pastis-organic", "fresh-prompts.json")
    if args.prior_only:
        print(json.dumps(summarize(old, old_status), indent=2, allow_nan=False))
    else:
        new, new_status = load_batch(HERE, "prompts.json")
        normalized = lambda row: " ".join(row["query"].casefold().split())
        if set(map(normalized, old)) & set(map(normalized, new)):
            raise ValueError("Replication overlaps the previous evaluation")
        report = {"replication": summarize(new, new_status, old), "historical": summarize(old, old_status),
                  "by_prompt": new}
        print(json.dumps(report, indent=2, allow_nan=False))

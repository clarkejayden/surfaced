"""Reproduce the Pastis baseline gate as JSON on stdout (Python 3.9+, stdlib)."""
import hashlib
import json
import math
import random
from collections import Counter, defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import NormalDist, mean, stdev

AUDIT = Path(__file__).resolve().parent.parent
RUNS = frozenset(range(3))
MARGIN = 5.0
ALPHA = 0.05
DRAWS = 20_000
SEED = 20261212
INPUTS = (
    "plan.json", "reference-freeze.json", "collection.json", "prompts.json", "real.json",
    "simulated.json", "statistics.json", "pastis-source-check.json",
    "cited-source-check/queries.json",
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_records(prompts, records, source):
    grouped = defaultdict(dict)
    status = Counter()
    for record in records:
        pid, run = record["prompt"], record["run"]
        require(
            pid in prompts and run in RUNS and run not in grouped[pid]
            and record["source"] == source and record["engine"] == "google_ai_mode",
            f"Invalid or duplicate {source} record for {pid}/{run}",
        )
        state = record["status"]
        require(state in {"ok", "no_answer", "error"}, f"Unknown status: {state}")
        status[state] += 1
        grouped[pid][run] = (
            int("pastis" in record["businesses_mentioned_in_order"]) if state == "ok" else None
        )
    status["missing"] = len(prompts) * len(RUNS) - len(records)
    return grouped, dict(status)


def t_cdf(value, df):
    # t = sqrt(df) * tan(theta) transforms Student's t density into cos(theta)^(df - 1).
    # Integrate from 0 to theta and normalize with the integral from 0 to pi/2.
    theta = math.atan(value / math.sqrt(df))
    sine, cosine = math.sin(theta), math.cos(theta)
    exponent = df - 1
    integral, half_mass = (sine, 1.0) if exponent % 2 else (theta, math.pi / 2)
    for power in range(2 + exponent % 2, exponent + 1, 2):
        integral = (sine * cosine ** (power - 1) + (power - 1) * integral) / power
        half_mass *= (power - 1) / power
    return 0.5 + 0.5 * integral / half_mass


def equivalence(gaps):
    n = len(gaps)
    bias = float(mean(gaps))
    sd = stdev(gaps)
    standard_error = sd / math.sqrt(n)
    df = n - 1
    lo, hi = 0.0, 10.0  # Brackets the 95th percentile for every positive integer df.
    for _ in range(60):
        mid = (lo + hi) / 2
        if t_cdf(mid, df) < 1 - ALPHA:
            lo = mid
        else:
            hi = mid
    half_width = (lo + hi) / 2 * standard_error
    p_lower = t_cdf((-MARGIN - bias) / standard_error, df)
    p_upper = t_cdf((bias - MARGIN) / standard_error, df)
    p = max(p_lower, p_upper)
    return {
        "independent_prompt_n": n, "df": df, "alpha": ALPHA,
        "proposed_smallest_useful_projected_lift_pp": 10,
        "proposed_equivalence_bounds_pp": [-MARGIN, MARGIN],
        "mean_bias_pp": bias, "sample_sd_pp": sd, "standard_error_pp": standard_error,
        "ci90_pp": [bias - half_width, bias + half_width],
        "p_one_sided_lower_bound": p_lower, "p_one_sided_upper_bound": p_upper,
        "p_tost": p, "establishes_equivalence": p < ALPHA,
    }


def brier(google, simulated_rate):
    scores = {"google_loo": [], "simulator": [], "always_absent": []}
    for index, outcome in enumerate(google):
        other_two = google[:index] + google[index + 1:]
        scores["google_loo"].append((Fraction(sum(other_two), 2) - outcome) ** 2)
        scores["simulator"].append((simulated_rate - outcome) ** 2)
        scores["always_absent"].append(outcome ** 2)
    return {label: mean(losses) for label, losses in scores.items()}


def percentile(sorted_values, probability):
    position = probability * (len(sorted_values) - 1)
    lower = math.floor(position)
    return sorted_values[lower] + (position - lower) * (
        sorted_values[math.ceil(position)] - sorted_values[lower]
    )


def repeatability(rows):
    strata = defaultdict(list)
    for row in rows:
        row_scores = row["brier"]
        row_scores["excess"] = row_scores["simulator"] - row_scores["google_loo"]
        strata[row["intent"]].append(row_scores["excess"])
    rng = random.Random(SEED)
    draws = sorted(
        float(mean(rng.choice(strata[intent]) for intent in sorted(strata) for _ in strata[intent]))
        for _ in range(DRAWS)
    )
    averages = {key: float(mean(row["brier"][key] for row in rows)) for key in rows[0]["brier"]}
    for row in rows:
        row["brier"] = {key: float(score) for key, score in row["brier"].items()}
    return {
        "prompt_n": len(rows), "google_targets": sum(row["google_scored"] for row in rows),
        "mean_prompt_brier": averages,
        "excess_ci90": [percentile(draws, .05), percentile(draws, .95)],
        "bootstrap": {"unit": "prompt within intent", "draws": DRAWS, "seed": SEED},
    }


def error_summary(rows):
    gaps = [row["gap_pp"] for row in rows]
    return {
        "bias_pp": float(mean(gaps)), "mae_pp": float(mean(map(abs, gaps))),
        "rmse_pp": math.sqrt(mean(gap ** 2 for gap in gaps)), "error_sd_pp": stdev(gaps),
    }


def source_diagnostics(rows, ordinary, replay):
    ordinary = {row["id"]: row for row in ordinary}
    replay = {row["id"]: row for row in replay}
    by_label = {}
    for label, positive in (("google_positive", True), ("google_negative", False)):
        group = [row["id"] for row in rows if bool(row["google_mentions"]) == positive]
        by_label[label] = {
            "prompts": len(group),
            "ordinary_frozen_evidence_with_target": sum(
                bool(ordinary[pid]["sources_containing_pastis_in_text_or_url"]) for pid in group
            ),
            "ordinary_fetched_page_text_with_target": sum(
                bool(replay[pid]["ordinaryFetchedPageURLsWithTarget"]) for pid in group
            ),
            "conditional_citation_replay_page_text_with_target": sum(
                bool(replay[pid]["pageMatches"]) for pid in group
            ),
        }
    cases = []
    for row in rows:
        pid = row["id"]
        frozen = ordinary[pid]
        cited = replay[pid]
        require(frozen["observed_mentions"] == cited["observedMentions"] == row["google_mentions"]
                and frozen["simulated_mentions"] == row["simulator_mentions"], f"Source count mismatch: {pid}")
        if not (row["google_mentions"] or row["simulator_mentions"]):
            continue
        cases.append({
            "id": pid, "query": row["query"],
            "ordinary_target_sources": frozen["sources_containing_pastis_in_text_or_url"],
            "replay_target_page_ids": cited["pageMatches"], "replay_readable_slots": cited["readable"],
            "homepage_eligible_rank": (cited["pastisHomepageEligible"] or {}).get("eligibleOrder"),
            "google_pastis_card_runs": cited["pastisCardRuns"],
            "google_homepage_citation_runs": cited["pastisHomepageCitedRuns"],
            "google_mention_runs_with_both_card_and_homepage": sorted(
                set(row["google_mention_runs"]) & set(cited["pastisCardRuns"])
                & set(cited["pastisHomepageCitedRuns"])
            ),
        })
    return {"counts": by_label, "cases": cases}


def run():
    raw = {name: (AUDIT / name).read_bytes() for name in INPUTS}
    data = {name: json.loads(payload) for name, payload in raw.items()}
    hashes = {name: hashlib.sha256(payload).hexdigest() for name, payload in raw.items()}
    require(hashes["prompts.json"] == data["plan.json"]["prompts_sha256"], "Prompt freeze mismatch")
    require(hashes["real.json"] == data["reference-freeze.json"]["real_sha256"], "Reference freeze mismatch")
    collection = data["collection.json"]
    for name, expected in collection["files_sha256"].items():
        if name in hashes:
            require(hashes[name] == expected, f"Collection manifest mismatch: {name}")
    require(collection["normalized_prior_query_collisions"] == 0, "Collection reports prior-prompt overlap")
    prompts = {row["id"]: row for row in data["prompts.json"]}
    intent_counts = Counter(row["intent"] for row in prompts.values())
    require(len(prompts) == len(data["prompts.json"]) == 25
            and sorted(intent_counts.values()) == [5] * 5
            and all(row["split"] == "holdout" for row in prompts.values()), "Expected frozen 25-question holdout")
    google, google_status = load_records(prompts, data["real.json"], "real")
    simulator, simulator_status = load_records(prompts, data["simulated.json"], "simulated")
    coverage = {"requested_prompts": len(prompts), "scheduled_runs_per_arm": len(prompts) * len(RUNS)}
    rows = []
    for pid, prompt in prompts.items():
        actual = [value for _, value in sorted(google[pid].items()) if value is not None]
        forecast = [value for _, value in sorted(simulator[pid].items()) if value is not None]
        if not actual or not forecast:
            continue
        actual_rate = Fraction(sum(actual), len(actual))
        forecast_rate = Fraction(sum(forecast), len(forecast))
        rows.append({
            "id": pid, "intent": prompt["intent"], "query": prompt["text"],
            "google_scored": len(actual), "google_mentions": sum(actual),
            "google_mention_runs": sorted(i for i, value in google[pid].items() if value == 1),
            "google_rate": float(actual_rate),
            "simulator_scored": len(forecast), "simulator_mentions": sum(forecast), "simulator_rate": float(forecast_rate),
            "gap_pp": 100 * (forecast_rate - actual_rate),
            "brier": brier(actual, forecast_rate) if len(actual) == len(RUNS) else None,
        })
    full = [row for row in rows if row["google_scored"] == row["simulator_scored"] == len(RUNS)]
    coverage.update({"matched_prompts": len(rows), "fully_scored_prompts": len(full)})
    for label, status in (("google", google_status), ("simulator", simulator_status)):
        coverage[label] = {
            "status": status, "matched_scored": sum(row[f"{label}_scored"] for row in rows),
            "matched_mentions": sum(row[f"{label}_mentions"] for row in rows),
        }
    reference = data["statistics.json"]["replication"]
    existing_rows = {row["id"]: row for row in data["statistics.json"]["by_prompt"]}
    for row in rows:
        saved = existing_rows[row["id"]]
        require(
            (row["google_scored"], row["google_mentions"], row["simulator_scored"], row["simulator_mentions"])
            == (saved["real_n"], saved["real"], saved["simulated_n"], saved["simulated"]),
            f"Existing prompt counts disagree for {row['id']}",
        )
    for key in ("requested_prompts", "matched_prompts", "fully_scored_prompts"):
        require(coverage[key] == reference[key], f"Existing coverage differs for {key}")
    for label, saved_label in (("google", "real"), ("simulator", "simulated")):
        observed = coverage[label]
        require(observed["status"] == reference["status"][saved_label]
                and observed["matched_scored"] == reference[saved_label]["scored"]
                and observed["matched_mentions"] == reference[saved_label]["mentions"],
                f"Existing {label} aggregates disagree")

    google_positive = sum(row["google_mentions"] > 0 for row in rows)
    simulator_positive = sum(row["simulator_mentions"] > 0 for row in rows)
    both_positive = sum(bool(row["google_mentions"] and row["simulator_mentions"]) for row in rows)
    any_mention = {
        "google": google_positive, "simulator": simulator_positive, "both": both_positive,
        "google_only": google_positive - both_positive, "simulator_only": simulator_positive - both_positive,
    }
    require(any_mention == reference["any_mention_questions"], "Existing any-mention counts disagree")
    discordant_pairs = sum(row["google_mentions"] * (row["google_scored"] - row["google_mentions"]) for row in rows)
    repeat_pairs = sum(math.comb(row["google_scored"], 2) for row in rows)
    disagreement = {"discordant_pairs": discordant_pairs, "possible_pairs": repeat_pairs,
                    "rate": discordant_pairs / repeat_pairs}
    require(disagreement == reference["real_repeat_disagreement"], "Existing Google repeat counts disagree")
    errors = error_summary(rows)
    complete_case = error_summary(full)
    for measured, saved in ((errors, reference), (complete_case, reference["complete_case_error"])):
        for key, value in measured.items():
            require(math.isclose(value, saved[key], abs_tol=1e-12), f"Existing statistic differs for {key}")

    primary = equivalence([row["gap_pp"] for row in rows])
    for row in rows:
        row["gap_pp"] = float(row["gap_pp"])
    sigma = primary["sample_sd_pp"]
    target_power = .80
    normal = NormalDist()
    rough_n = math.ceil(
        (sigma / MARGIN * (normal.inv_cdf(1 - ALPHA) + normal.inv_cdf((1 + target_power) / 2))) ** 2
    )
    intent_count = len(intent_counts)

    # The historical parameters are frozen upstream. Score the new rows here.
    old_fit = reference["out_of_sample"]
    line = old_fit["prior_line"]
    prior_line_mae = 100 * mean(
        abs(min(1, max(0, line["intercept"] + line["slope"] * row["simulator_rate"])) - row["google_rate"])
        for row in rows
    )
    prior_constant_mae = 100 * mean(abs(old_fit["prior_rate"] - row["google_rate"]) for row in rows)
    require(math.isclose(prior_line_mae, old_fit["prior_line_mae_pp"])
            and math.isclose(prior_constant_mae, old_fit["constant_mae_pp"]), "Existing held-out MAE disagrees")
    return {
        "scope": "December 12, 2026; Pastis, Meatpacking NYC; unchanged site; Haiku 5.5 vs Google AI Mode",
        "input_sha256": hashes, "intent_prompt_counts": dict(intent_counts),
        "coverage": coverage, "any_mention_prompts": any_mention, "google_repeat_disagreement": disagreement,
        "primary_t_tost": primary, "prompt_errors_pp": errors, "complete_case_errors_pp": complete_case,
        "secondary_repeatability": repeatability([row for row in rows if row["brier"] is not None]),
        "secondary_historical_fit_transfer": {
            "prior_fit_mae_pp": prior_line_mae, "unchanged_mae_pp": errors["mae_pp"],
            "prior_constant_mae_pp": prior_constant_mae,
        },
        "secondary_sources": source_diagnostics(
            rows, data["pastis-source-check.json"], data["cited-source-check/queries.json"]
        ),
        "proposed_prospective_guardrails": {
            "min_paired_prompt_coverage": .95, "min_scorable_run_coverage_per_arm": .95,
            "brier_engineering_targets": ["below_always_absent", "at_or_below_google_leave_one_out"],
            "min_google_positive_diagnostic_prompts": 30,
            "google_positive_recall_one_sided_wilson_confidence": .95,
            "min_google_positive_recall_lower_bound_exclusive": .50,
        },
        "illustrative_planning_only": {
            "approximate_power": target_power, "assumed_true_bias_pp": 0,
            "assumed_prompt_sd_pp": sigma, "normal_approximation_prompt_n": rough_n,
            "rounded_up_for_equal_intents_prompt_n": math.ceil(rough_n / intent_count) * intent_count,
        },
        "by_prompt": rows,
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, sort_keys=True, allow_nan=False))

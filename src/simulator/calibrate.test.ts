import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnswerRecord, EngineId, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";
import { calibrateSimulator, compareBaselines, nameAgreement } from "./calibrate.js";

function row(prompt: string, names: string[], options: Partial<AnswerRecord> = {}): AnswerRecord {
  return {
    prompt, businesses_mentioned_in_order: names, engine: "chatgpt", run: 0,
    raw_text: "", cited_urls: [], created_at: "", status: "ok", source: "real", ...options,
  };
}

const sim = (prompt: string, names: string[], engine: EngineId = "chatgpt") =>
  row(prompt, names, { engine, source: "simulated" });

test("calibration pools scored answers from shared prompt and engine cells", () => {
  const real = [
    row("p1", ["target", "target"]), row("p1", ["rival"], { run: 1 }),
    row("p2", ["target"]), row("p2", ["excluded"], { run: 1, status: "error" }),
    row("p3", ["outside"]), row("p4", ["outside"], { engine: "google_ai_mode" }),
  ];
  const predicted = [sim("p1", ["rival"]), sim("p2", ["target", "rival"]), sim("p4", ["outside"])];
  const report = compareBaselines(real, predicted);
  assert.equal(report.coverage.prompt_engines, 5);
  assert.equal(report.coverage.matched_scored_prompt_engines, 2);
  assert.equal(report.coverage.real.matched_scored, 3);
  assert.equal(report.coverage.comparison.matched_scored, 2);
  assert.deepEqual(report.businesses, [
    { business_id: "rival", real_mention_count: 1, real_mention_denominator: 3, real_mention_rate: 1 / 3,
      comparison_mention_count: 2, comparison_mention_denominator: 2, comparison_mention_rate: 1,
      gap_percentage_points: 100 * (1 - 1 / 3) },
    { business_id: "target", real_mention_count: 2, real_mention_denominator: 3, real_mention_rate: 2 / 3,
      comparison_mention_count: 1, comparison_mention_denominator: 2, comparison_mention_rate: 0.5,
      gap_percentage_points: 100 * (0.5 - 2 / 3) },
  ]);
  assert.equal(report.pearson_r, -1);
  assert.equal(Object.hasOwn(report, "target_detection"), false);
  assert.deepEqual(compareBaselines(real, predicted, "target").target_detection?.recall, { count: 1, of: 2, rate: 0.5 });
});

test("target detection counts sparse mentions once per prompt and engine and keeps unscorable cells visible", () => {
  const google = "google_ai_mode";
  const predicted = [
    sim("miss", []),
    sim("miss", [], google),
    row("abstain", ["target"], { source: "simulated", status: "no_answer" }),
    sim("false-positive", ["target"]),
    sim("no-scorable-real", ["target"]),
    sim("comparison-only", ["target"]),
  ];
  const real = [
    row("miss", ["target"]), row("miss", ["target"], { run: 1 }), row("miss", [], { engine: google }),
    row("abstain", ["target"]),
    row("false-positive", []),
    row("missing-comparison", []),
    row("no-scorable-real", [], { status: "error" }),
    row("no-scorable-real", ["target"], { run: 1, status: "legacy" as AnswerRecord["status"] }),
  ];
  assert.deepEqual(compareBaselines(real, predicted, "target").target_detection, {
    business_id: "target",
    unit: "prompt_engine",
    real_positive: { total: 2, caught: 0, missed: 1, unscorable_comparison: 1 },
    real_negative: { total: 3, false_positive: 1, correct_negative: 1, unscorable_comparison: 1 },
    no_scorable_real: 1,
    comparison_only: 1,
    recall: { count: 0, of: 1, rate: 0 },
    recovery: { count: 0, of: 2, rate: 0 },
  });
  const unpaired = compareBaselines(real, [], "target").target_detection!;
  assert.deepEqual(unpaired.recall, { count: 0, of: 0, rate: null });
  assert.deepEqual(unpaired.recovery, { count: 0, of: 2, rate: 0 });
});

test("calibration exposes unscored statuses and one-sided mentions in matched cells", () => {
  const report = compareBaselines([
    row("p1", ["real-only"]),
    row("p1", ["excluded"], { run: 1, status: "no_answer" }),
    row("p1", ["excluded"], { run: 2, status: "error" }),
    // The CLI reads saved JSON, which can contain statuses outside AnswerRecord.
    row("p1", ["excluded"], { run: 3, status: "unknown" as AnswerRecord["status"] }),
    row("p2", ["excluded"], { status: "no_answer" }),
  ], [sim("p1", []), row("p1", ["sim-only"], { source: "simulated", run: 1 }), sim("p2", ["excluded"])]);

  assert.deepEqual(report.coverage, {
    prompt_engines: 2, matched_scored_prompt_engines: 1,
    real: { total: 5, scored: 1, error: 1, no_answer: 2, unknown: 1, matched_scored: 1 },
    comparison: { total: 3, scored: 3, error: 0, no_answer: 0, unknown: 0, matched_scored: 2 },
  });
  assert.deepEqual(report.cells[1], {
    prompt: "p2", engine: "chatgpt", matched: false,
    real: { total: 1, scored: 0, error: 0, no_answer: 1, unknown: 0 },
    comparison: { total: 1, scored: 1, error: 0, no_answer: 0, unknown: 0 },
  });
  assert.deepEqual(report.businesses, [
    { business_id: "real-only", real_mention_count: 1, real_mention_denominator: 1, real_mention_rate: 1,
      comparison_mention_count: 0, comparison_mention_denominator: 2, comparison_mention_rate: 0, gap_percentage_points: -100 },
    { business_id: "sim-only", real_mention_count: 0, real_mention_denominator: 1, real_mention_rate: 0,
      comparison_mention_count: 1, comparison_mention_denominator: 2, comparison_mention_rate: 0.5, gap_percentage_points: 50 },
  ]);
});

test("baseline-only calibration scores held-out prompts per engine and skips calls where the audit is missing", async () => {
  const prompt: Prompt = { id: "p", text: "things to do", intent: "discovery", qualifier: "", phrasing: "short", split: "holdout", fast_mode: true };
  const baseline: SnapshotSet = { id: "original", snapshots: {}, context: {} };
  const inputs = {
    prompts: [prompt, { ...prompt, id: "missing" }, { ...prompt, id: "train", split: "tuning" as const }],
    baseline, split: prompt.split, targetId: "target", engines: ["google_ai_mode", "chatgpt"] as EngineId[],
    real: [row("p", ["rival"]), row("train", ["target"]), row("missing", [], { status: "error" })],
    repeat: [row("p", ["target"])], orders: 1, seed: 19,
  };
  let calls = 0;
  const generate: SimulateFn = async (prompts, set, opts) => {
    calls++;
    assert.deepEqual(prompts, [prompt]);
    assert.equal(set, baseline);
    assert.deepEqual(opts, { engine: "chatgpt", orders: 1, seed: 19 });
    return [sim("p", ["rival"])];
  };
  const result = await calibrateSimulator(generate, inputs);
  assert.equal(calls, 1);
  assert.deepEqual(result.prompt_ids, ["p", "missing"]);
  const [google, chatgpt] = result.reports;
  assert.equal(google!.target.gap_percentage_points, null);
  assert.equal(chatgpt!.target.gap_percentage_points, 0);
  assert.equal(chatgpt!.target.real_denominator, 1);
  assert.equal(chatgpt!.target.real_count, 0);
  assert.deepEqual(chatgpt!.no_scored_real_prompt_ids, ["missing"]);
  assert.equal(chatgpt!.simulated_vs_real.target_detection?.no_scorable_real, 1);
  assert.deepEqual(chatgpt!.simulated_vs_real.target_detection?.recovery, { count: 0, of: 0, rate: null });
  assert.equal(chatgpt!.real_repeat_vs_real!.businesses.length, 2);
  assert.equal(chatgpt!.real_repeat_vs_real!.target_detection?.real_negative.false_positive, 1);
  const changed = { id: "edited", context: { p: ["editedPage"] }, snapshots: {
    editedPage: { id: "editedPage", kind: "other" as const, url: "https://example.test/", fetched_at: "", markdown: "", edited_from: "originalPage" },
  } };
  await assert.rejects(calibrateSimulator(generate, { ...inputs, baseline: changed }), /unchanged/);
  await assert.rejects(calibrateSimulator(generate, { ...inputs, real: [...inputs.real, inputs.real[0]!] }), /Duplicate/);
  assert.equal(calls, 1);
});

test("calibration reports why a correlation is unavailable", () => {
  const unmatched = compareBaselines([row("p1", ["a"])], [sim("p2", ["a"])]);
  assert.equal(unmatched.reason, "no_matched_scored_prompt_engines");
  assert.deepEqual(unmatched.businesses, []);
  const unnamed = compareBaselines([row("p1", [])], [sim("p1", [])]);
  assert.equal(unnamed.coverage.real.matched_scored, 1);
  assert.equal(unnamed.reason, "fewer_than_two_named_businesses");
  assert.deepEqual(unnamed.businesses, []);
  assert.equal(compareBaselines([row("p1", ["a"])], [sim("p1", ["a"])]).reason, "fewer_than_two_named_businesses");
  const constant = compareBaselines([row("p1", ["a", "b"])], [row("p1", ["b"])]);
  assert.equal(constant.reason, "constant_mention_rates");
  assert.equal(constant.pearson_r, null);
  assert.throws(() => compareBaselines([sim("p1", ["a"])], []), /real baseline/);
});

test("name agreement compares every name per question, with real repeats as the ceiling", () => {
  const real = [
    row("p1", ["a", "b"]), row("p1", ["a", "c"], { run: 1 }),
    row("p2", ["d"]), row("p2", ["x"], { run: 1, status: "error" }),
    row("p3", ["e"]),
  ];
  const predicted = [sim("p1", ["a", "z"]), sim("p2", ["d", "d"]), sim("p9", ["a"])];
  const n = nameAgreement(real, predicted);
  // p1: {a,z} vs {a,b} and {a,c}: 1/3 each; p2: {d} vs {d}: 1. p3 has no simulation, p9 no real answer.
  assert.equal(n.cells, 2);
  assert.equal(n.comparison_vs_real.same_names, 0.667);
  // Of the simulator's names, half are real on p1 and all on p2; of real names, half are found on p1.
  assert.equal(n.comparison_vs_real.comparison_names_real_also_named, 0.75);
  assert.equal(n.comparison_vs_real.real_names_comparison_also_named, 0.75);
  // Only p1 has two scored real answers: {a,b} vs {a,c}.
  assert.deepEqual(n.real_vs_real, { cells: 1, same_names: 0.333, named_again: 0.5 });
  assert.deepEqual(n.names_per_answer, { real: 1.5, comparison: 1.5 });
  assert.deepEqual(n.added, [{ business_id: "z", questions: 1 }]);
  assert.deepEqual(n.dropped, [{ business_id: "b", questions: -0.5 }, { business_id: "c", questions: -0.5 }]);
});

test("name agreement counts two answers that both name nobody as the same", () => {
  const n = nameAgreement([row("p1", []), row("p1", [], { run: 1 })], [sim("p1", [])]);
  assert.equal(n.comparison_vs_real.same_names, 1);
  assert.equal(n.comparison_vs_real.comparison_names_real_also_named, null);
  assert.deepEqual(n.real_vs_real, { cells: 1, same_names: 1, named_again: null });
});

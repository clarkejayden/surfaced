import assert from "node:assert/strict";
import { test } from "node:test";
import { calibration, coverage, grade, helpingFixes, joinNames, proofStory, questionTally, winningExamples } from "./honesty.js";

test("only fixes with a lift above zero are recommended", () => {
  const fixes = [{ id: "a", lift_points: -1.5 }, { id: "b", lift_points: 0 }, { id: "c" }, { id: "d", lift_points: 8 }];
  assert.deepEqual(helpingFixes(fixes).map((f) => f.id), ["d"]);
});

test("proof keeps only answers that skipped you before and name you after", () => {
  const side = (named_target: boolean) => ({ named_target, named: named_target ? ["pastis"] : ["coppelia"] });
  const ex = [
    { prompt: "loss", before: side(true), after: side(false) },
    { prompt: "same", before: side(true), after: side(true) },
    { prompt: "win", before: side(false), after: side(true) },
  ];
  assert.deepEqual(winningExamples(ex).map((e) => e.prompt), ["win"]);
});

test("calibration: Pastis's 83% simulated vs 15% real is not calibrated", () => {
  assert.equal(calibration(10 / 12, 23 / 150)?.calibrated, false);
  assert.equal(calibration(0.2, 0.15)?.calibrated, true);
  assert.equal(calibration(null, 0.15), null);
});

test("a question counts as named when most of its answers name you", () => {
  const a = (prompt_id: string, named_target: boolean) => ({ prompt_id, named_target });
  assert.deepEqual(questionTally([a("q1", true), a("q1", true), a("q1", false), a("q2", true), a("q2", false), a("q3", false)]), { named: 1, of: 3 });
});

test("proof reads as a story an owner can follow", () => {
  const e = {
    prompt: "cheap eats in the Meatpacking District open late",
    before: { named_target: false, named: ["coppelia", "osteria_57"] },
    after: { named_target: true, named: ["pastis", "coppelia"] },
  };
  assert.equal(
    proofStory(e, "Answer-first FAQ", "pastis"),
    "Today AI skipped you for “cheap eats in the Meatpacking District open late” and picked Coppelia and Osteria 57. With “Answer-first FAQ”, it picks you.",
  );
  assert.equal(joinNames(["A", "B", "C"]), "A, B and C");
});

test("the score counts every answer and every question, not the examples on screen", () => {
  // Beat The Bomb, 12-13: 10 questions x 3 runs x 2 AIs, named in 10 answers across 6 questions.
  const prompts = Array.from({ length: 10 }, (_, i) => ({ target: { count: i < 6 ? (i < 4 ? 2 : 1) : 0 } }));
  const d = { visibility: { mention: { count: 10, of: 60 }, prompts: 10, runs_per_prompt: 3, engines: ["google_ai_mode", "chatgpt"] }, prompts };
  const q = coverage(d);
  assert.deepEqual([q.named, q.answers, q.inQuestions, q.questions, q.missing], [10, 60, 6, 10, 0]);
  assert.equal(Math.round(q.share * 100), 17);
  assert.equal(grade(q.share).word, "Weak");
  assert.equal(grade(0.29).word, "Mixed");
  assert.equal(grade(0.47).word, "Mixed");
  assert.equal(grade(0.7).word, "Strong");
});

test("answers that didn't come back are counted as missing, not as misses", () => {
  const d = { visibility: { mention: { count: 31, of: 168 }, prompts: 50, runs_per_prompt: 3, engines: ["google_ai_mode", "chatgpt"] }, prompts: [] };
  assert.equal(coverage(d).missing, 132);
});

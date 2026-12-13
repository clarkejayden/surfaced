import assert from "node:assert/strict";
import { test } from "node:test";
import { compareChecks, type AnswerLike } from "./recheck.js";

const ans = (prompt_id: string, named: string[]): AnswerLike => ({ prompt_id, prompt: `q ${prompt_id}`, named_target: named.includes("Pastis"), named });

test("counts questions named before and after, on the questions both checks asked", () => {
  const before = [
    ans("a", ["Coppelia"]),
    ans("a", ["Coppelia", "Pastis"]),
    ans("a", ["Coppelia"]), // a: 1 of 3, not named
    ans("b", ["Pastis"]), // b: named
    ans("c", ["Sirrah"]), // c: only in before, ignored
  ];
  const after = [ans("a", ["Pastis", "Coppelia"]), ans("b", ["Sirrah"]), ans("d", ["Pastis"])];
  const r = compareChecks(before, after, "Pastis");
  assert.equal(r.questions, 2);
  assert.equal(r.before, 1);
  assert.equal(r.after, 1);
  assert.deepEqual(r.gained, [{ prompt_id: "a", prompt: "q a", picked: ["Coppelia"] }]);
  assert.deepEqual(r.lost, [{ prompt_id: "b", prompt: "q b", picked: ["Sirrah"] }]);
  assert.equal(r.min_answers, 1);
});

test("no shared questions means nothing to compare", () => {
  const r = compareChecks([ans("a", ["Pastis"])], [ans("b", ["Pastis"])], "Pastis");
  assert.equal(r.questions, 0);
  assert.equal(r.min_answers, 0);
});

test("a re-check asks the engine again: its answers get their own cache key", async () => {
  const { answerCacheKey } = await import("../engines/index.js");
  const area = { location: "New York", coordinates: { latitude: 40.74, longitude: -74.0 } };
  const first = JSON.stringify(answerCacheKey("google_ai_mode", "brunch", area, 0));
  assert.equal(JSON.stringify(answerCacheKey("google_ai_mode", "brunch", area, 0)), first);
  assert.notEqual(JSON.stringify(answerCacheKey("google_ai_mode", "brunch", area, 0, "2026-12-12T21:56:41.647Z")), first);
});

test("every re-check says whether its change is beyond normal variation", () => {
  const qs = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
  const check = (namedFor: string[]) => qs.map((q) => ans(q, namedFor.includes(q) ? ["Pastis"] : ["Sirrah"]));
  // 8 → 9 of 10, single answers each side: the kind of move real AI makes on its own.
  const small = compareChecks(check(qs.slice(0, 8)), check(qs.slice(0, 9)), "Pastis");
  assert.equal(small.verdict, "normal_variation");
  assert.match(small.reason, /^Within normal variation/);
  assert.equal(small.min_answers, 1);
  // 1 → 6 of 10 is far beyond it.
  const big = compareChecks(check(["a"]), check(qs.slice(0, 6)), "Pastis");
  assert.equal(big.verdict, "likely_real");
  assert.ok(big.chance < 0.025);
  assert.deepEqual(Object.keys(big.needed), ["up", "down"]);
});

test("a business never named in a full report: one mention in a quick re-check is likely real", () => {
  const qs = Array.from({ length: 50 }, (_, i) => `q${i}`);
  const report = qs.flatMap((q) => [0, 1, 2].map(() => ans(q, ["Sirrah"])));
  const quick = qs.slice(0, 10).map((q, i) => ans(q, i === 0 ? ["Pastis"] : ["Sirrah"]));
  const r = compareChecks(report, quick, "Pastis");
  assert.deepEqual([r.questions, r.before, r.after, r.verdict], [10, 0, 1, "likely_real"]);
});

test("a full report's repeat answers set the business's own noise", () => {
  const qs = Array.from({ length: 50 }, (_, i) => `q${i}`);
  // Named for 15 of 50 questions, every one of 3 answers agreeing: a steady business.
  const steady = qs.flatMap((q, i) => [0, 1, 2].map(() => ans(q, i < 15 ? ["Pastis"] : ["Sirrah"])));
  // Same rate, but questions split 1 of 3 or 2 of 3: a flippy one.
  const flippy = qs.flatMap((q, i) => [0, 1, 2].map((run) => ans(q, (i + run) % 10 < 3 ? ["Pastis"] : ["Sirrah"])));
  const quick = qs.slice(0, 10).map((q) => ans(q, ["Pastis"]));
  const s = compareChecks(steady, quick, "Pastis");
  const f = compareChecks(flippy, quick, "Pastis");
  assert.ok(s.agreement > f.agreement, `steady ${s.agreement.toFixed(2)}, flippy ${f.agreement.toFixed(2)}`);
  assert.ok(s.needed.up! <= f.needed.up!);
});

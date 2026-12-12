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

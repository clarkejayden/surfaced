import assert from "node:assert/strict";
import { test } from "node:test";
import { labelAnswer, renderQuestion } from "../accuracy/score.js";
import { confirmedFactsFor, factActivity, factQuestions } from "./facts-live.js";

test("only businesses with confirmed facts are fact-checked", () => {
  assert.ok(confirmedFactsFor("pastis")?.sheet.confirmed_at);
  assert.equal(confirmedFactsFor("harbor_test_kitchen"), undefined);
});

test("every fact question is checked, not the identity probe", () => {
  const ids = factQuestions().map((q) => q.id);
  assert.ok(!ids.includes("identity"));
  assert.ok(ids.includes("hours_close_fri") && ids.includes("phone") && ids.length >= 8);
});

test("a wrong closing time becomes a feed event in the owner's words", () => {
  const facts = confirmedFactsFor("pastis")!;
  const q = factQuestions().find((x) => x.id === "hours_close_fri")!;
  const question = renderQuestion(q, facts.sheet);
  const r = labelAnswer(q, facts.sheet, { question_id: q.id, engine: "google_ai_mode", run: 0, status: "ok", raw_text: "Pastis closes at 10 PM on Fridays." })!;
  assert.equal(r.label, "wrong");
  const a = factActivity(q, question, r);
  assert.equal(a.kind, "fact");
  if (a.kind !== "fact") return;
  assert.equal(a.fact, "Friday closing time");
  assert.equal(a.label_text, "Wrong");
  assert.ok(a.said && a.truth && a.said !== a.truth, `${a.said} vs ${a.truth}`);
});

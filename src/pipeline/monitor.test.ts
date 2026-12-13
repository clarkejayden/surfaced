import assert from "node:assert/strict";
import { test } from "node:test";
import { alertsBetween, comparableChecks, historyPoint, isReplay, latestPair, nextWeeklyCheck, sameQuestions, type BatchLike } from "./monitor.js";

const rec = (prompt: string, named: string[]) => ({ prompt, engine: "google_ai_mode", run: 0, source: "live", businesses_mentioned_in_order: named, cited_urls: [], raw_text: "", status: "ok", created_at: "" });
const batch = (created_at: string, records: ReturnType<typeof rec>[], facts?: BatchLike["facts"]): BatchLike => ({
  key: `pastis/${created_at}`,
  created_at,
  mode: "fast",
  business_id: "pastis",
  files: {
    "real.json": records,
    "businesses.json": [
      { id: "pastis", name: "Pastis", aliases: [], domains: [] },
      { id: "serafina", name: "Serafina", aliases: [], domains: [] },
    ],
    "prompts.json": [
      { id: "q1", text: "brunch nearby" },
      { id: "q2", text: "late dinner" },
    ],
  },
  facts,
});

test("history counts questions where most answers name you", () => {
  const p = historyPoint(batch("t1", [rec("q1", ["pastis"]), rec("q1", ["serafina"]), rec("q1", ["pastis"]), rec("q2", ["serafina"])]));
  assert.deepEqual({ questions: p.questions, named: p.named, rate: p.rate }, { questions: 2, named: 1, rate: 0.5 });
});

test("alerts: overtaken, new wrong and fixed facts; one question flipping each way is noise", () => {
  const prev = batch("t1", [rec("q1", ["pastis"]), rec("q2", ["serafina"])], [
    { question_id: "hours_close_fri", label: "correct", said: "00:00", truth: "00:00" },
    { question_id: "phone", label: "wrong", said: "(212) 555-0000", truth: "(212) 929-4844" },
  ]);
  const curr = batch("t2", [rec("q1", ["serafina"]), rec("q1", ["serafina"]), rec("q1", ["serafina"]), rec("q2", ["pastis", "serafina"])], [
    { question_id: "hours_close_fri", label: "wrong", said: "22:00", truth: "00:00" },
    { question_id: "phone", label: "correct", said: "(212) 929-4844", truth: "(212) 929-4844" },
  ]);
  const kinds = alertsBetween(prev, curr, "Pastis").map((a) => a.kind);
  assert.deepEqual(kinds, ["wrong_fact", "overtaken", "fixed_fact", "steady"]);
  const wrong = alertsBetween(prev, curr, "Pastis")[0]!;
  assert.equal(wrong.text, "AI now says your Friday closing time is 22:00. It's 00:00.");
  assert.equal(wrong.good, false);
});

// Ten questions, one answer each, naming Pastis for the given ones.
const tenQs = Array.from({ length: 10 }, (_, i) => ({ id: `q${i}`, text: `question ${i}` }));
const weekly = (created_at: string, namedFor: number[]) => {
  const b = batch(created_at, tenQs.map((q, i) => rec(q.id, namedFor.includes(i) ? ["pastis"] : ["serafina"])));
  b.files["prompts.json"] = tenQs;
  return b;
};

test("questions flipping by normal run-to-run variation get one calm line, not per-question alerts", () => {
  // 8 → 9 of 10, and 5 → 5 with two questions swapped: what real AI does with nothing changed.
  const up = alertsBetween(weekly("t1", [0, 1, 2, 3, 4, 5, 6, 7]), weekly("t2", [0, 1, 2, 3, 4, 5, 6, 7, 8]), "Pastis");
  assert.deepEqual(
    up.map((a) => [a.kind, a.text]),
    [["steady", "Small changes, within normal variation: named for 9 of 10 questions, up from 8. Real AI answers move this much between checks even with nothing changed."]],
  );
  const swapped = alertsBetween(weekly("t1", [0, 1, 2, 3, 4]), weekly("t2", [0, 1, 2, 5, 6]), "Pastis").filter((a) => a.kind !== "overtaken");
  assert.deepEqual(swapped.map((a) => a.kind), ["steady"]);
  assert.match(swapped[0]!.text, /still named for 5 of 10 questions, though 4 questions changed/);
});

test("a drop beyond normal variation lists the questions lost, not the stray ones gained", () => {
  const alerts = alertsBetween(weekly("t1", [0, 1, 2, 3, 4, 5, 6]), weekly("t2", [7]), "Pastis").filter((a) => a.kind !== "overtaken");
  assert.deepEqual(alerts.map((a) => a.kind), Array(7).fill("dropped"));
  assert.equal(alerts[0]!.text, "Google AI Mode stopped naming you for “question 0”; it picks Serafina now.");
});

// Ten questions asked on both engines: each engine's answer names Pastis or another place.
const both = (created_at: string, gam: number[], gpt: number[], gptOther = "serafina") => {
  const records = tenQs.flatMap((q, i) => [
    { ...rec(q.id, gam.includes(i) ? ["pastis"] : ["serafina"]), engine: "google_ai_mode" },
    { ...rec(q.id, gpt.includes(i) ? ["pastis"] : [gptOther]), engine: "chatgpt" },
  ]);
  const b = batch(created_at, records);
  b.files["prompts.json"] = tenQs;
  (b.files["businesses.json"] as unknown[]).push({ id: "balthazar", name: "Balthazar", aliases: [], domains: [] });
  return b;
};
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

test("a dropped question names the engine that stopped naming you, and whom that engine picks", () => {
  // ChatGPT drops Pastis from 7 questions and picks Balthazar; AI Mode keeps naming it.
  const alerts = alertsBetween(both("t1", all, all), both("t2", all, [7, 8, 9], "balthazar"), "Pastis").filter((a) => a.kind === "dropped");
  assert.equal(alerts.length, 7);
  assert.equal(alerts[0]!.text, "ChatGPT stopped naming you for “question 0”; it picks Balthazar now.");
});

test("a question both engines dropped names both", () => {
  const alerts = alertsBetween(both("t1", all, all), both("t2", [7, 8, 9], [7, 8, 9]), "Pastis").filter((a) => a.kind === "dropped");
  assert.equal(alerts[0]!.text, "ChatGPT and Google AI Mode stopped naming you for “question 0”; it picks Serafina now.");
});

test("a question that only flips pooled across engines stays 'AI'", () => {
  // Before: AI Mode names Pastis, ChatGPT is split 1 of 2 (pooled 2 of 3, named).
  // After: ChatGPT names it in neither answer (pooled 1 of 3, not named). Neither engine flipped on its own.
  const make = (created_at: string, gptYes: number) => {
    const records = tenQs.flatMap((q) => [
      { ...rec(q.id, ["pastis"]), engine: "google_ai_mode" },
      { ...rec(q.id, gptYes > 0 ? ["pastis"] : ["serafina"]), engine: "chatgpt" },
      { ...rec(q.id, ["serafina"]), engine: "chatgpt", run: 1 },
    ]);
    const b = batch(created_at, records);
    b.files["prompts.json"] = tenQs;
    return b;
  };
  const alerts = alertsBetween(make("t1", 1), make("t2", 0), "Pastis").filter((a) => a.kind === "dropped");
  assert.ok(alerts.length > 0, "the pooled drop is beyond normal variation");
  assert.equal(alerts[0]!.text, "AI stopped naming you for “question 0”; it picks Serafina now.");
});

test("a gained question names the engine that started naming you", () => {
  // ChatGPT already named Pastis everywhere; AI Mode starts to, so each question becomes named overall.
  const alerts = alertsBetween(both("t1", [], all), both("t2", all, all), "Pastis").filter((a) => a.kind === "gained");
  assert.ok(alerts.length > 0);
  assert.equal(alerts[0]!.text, "Google AI Mode now names you for “question 0” (it picked Serafina before).");
});

test("a rise beyond normal variation lists the questions gained", () => {
  const alerts = alertsBetween(weekly("t1", [0]), weekly("t2", [0, 1, 2, 3, 4, 5]), "Pastis");
  assert.deepEqual(alerts.map((a) => [a.kind, a.good]), Array(5).fill(["gained", true]));
  assert.ok(!alerts.some((a) => a.kind === "steady"), "a real move gets no 'within normal variation' line");
});

test("no change, no alerts", () => {
  const b = batch("t1", [rec("q1", ["pastis"])]);
  assert.deepEqual(alertsBetween(b, { ...b, created_at: "t2" }, "Pastis"), []);
});

test("the next weekly check is Friday 9am New York time", () => {
  assert.equal(nextWeeklyCheck(new Date("2026-12-12T22:00:00Z")).toISOString(), "2026-12-18T14:00:00.000Z");
  assert.equal(nextWeeklyCheck(new Date("2026-12-18T15:00:00Z")).toISOString(), "2026-12-25T14:00:00.000Z");
});

test("one answer either way isn't an overtake", () => {
  const prev = batch("t1", [rec("q1", ["pastis"]), rec("q2", ["pastis"])]);
  const curr = batch("t2", [rec("q1", ["serafina"]), rec("q2", ["pastis", "serafina"])]);
  assert.ok(!alertsBetween(prev, curr, "Pastis").some((a) => a.kind === "overtaken"));
});

test("checks that replayed cached answers aren't compared", () => {
  const withRaw = (created_at: string, fetched_at: string) => {
    const b = batch(created_at, [rec("q1", ["pastis"])]);
    b.files["raw.json"] = [{ fetched_at }, { fetched_at }];
    return b;
  };
  const fresh1 = withRaw("2026-12-12T20:47:37Z", "2026-12-12T20:46:00Z");
  const fresh2 = withRaw("2026-12-12T22:02:00Z", "2026-12-12T22:01:46Z");
  const replay = withRaw("2026-12-12T22:08:00Z", "2026-12-12T05:38:32Z");
  assert.equal(isReplay(replay), true);
  assert.equal(isReplay(fresh2), false);
  assert.equal(historyPoint(replay).replayed, true);
  assert.deepEqual(latestPair([fresh1, fresh2, replay])!.map((b) => b.created_at), [fresh1.created_at, fresh2.created_at]);
  assert.equal(latestPair([fresh1, replay]), null);
});

test("a check that asked different questions isn't compared with the latest", () => {
  const asked = (created_at: string, texts: string[]): BatchLike => ({
    key: created_at,
    created_at,
    mode: "fast",
    business_id: "joes",
    files: { "prompts.json": texts.map((text, i) => ({ id: `q${i}`, text })) },
  });
  const meatpacking = asked("2026-12-12T19:00:00Z", ["date night restaurants in the Meatpacking District", "late night food Meatpacking", "brunch Meatpacking"]);
  const village = asked("2026-12-12T21:00:00Z", ["best pizza slice in Greenwich Village", "late night pizza West Village", "Classic New York pizza  Greenwich Village"]);
  const again = asked("2026-12-19T14:00:00Z", ["best pizza slice in Greenwich Village", "late night pizza West Village", "classic new york pizza greenwich village"]);
  assert.equal(sameQuestions(meatpacking, village), false);
  assert.equal(sameQuestions(village, again), true, "same questions, wording case and spacing aside");
  assert.deepEqual(comparableChecks([meatpacking, village, again]).map((b) => b.key), [village.key, again.key]);
  assert.deepEqual(comparableChecks([meatpacking, village]).map((b) => b.key), [village.key], "a first check with new questions stands alone");

  // A quick check's questions are part of a full check's.
  const full = asked("2026-12-01T00:00:00Z", [...meatpacking.files["prompts.json"] as Array<{ text: string }>].map((p) => p.text).concat(["a", "b", "c", "d"]));
  assert.equal(sameQuestions(full, meatpacking), true);
});

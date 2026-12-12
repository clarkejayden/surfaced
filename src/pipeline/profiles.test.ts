import assert from "node:assert/strict";
import { test } from "node:test";
import { labelAnswer, renderQuestion } from "../accuracy/score.js";
import { confirmedFactsFor, factQuestions, QUESTION_LABELS } from "./facts-live.js";
import { PROFILES, profileFor } from "./profiles.js";
import { loadArea } from "./run.js";
import { makeBusiness, Roster } from "./roster.js";

test("the profile follows the name typed unless one is given", () => {
  assert.equal(profileFor("Quad").id, "quad");
  assert.equal(profileFor("joinquad.ai").id, "quad");
  assert.equal(profileFor("Pastis").id, "restaurant");
  assert.equal(profileFor("Quad Bar & Grill").id, "restaurant");
  assert.equal(profileFor("Anything", "quad").id, "quad");
});

test("Quad runs its own grid at Columbia; the restaurant path is unchanged", async () => {
  const q = PROFILES.quad;
  assert.equal(q.prompts.length, 50);
  assert.equal(q.prompts.filter((p) => p.fast_mode).length, 10);
  assert.ok(q.prompts.every((p) => p.id.startsWith("columbia.") && !/\bquad\b/i.test(p.text)));
  assert.equal(q.business?.id, "quad");
  assert.deepEqual(q.competitorQueries, []);
  assert.equal((await loadArea(q.area)).label, "Columbia");
  assert.equal((await loadArea()).label, "the Meatpacking District");
  assert.ok(PROFILES.restaurant.prompts[0]!.id.startsWith("meatpacking."));
  assert.equal(PROFILES.restaurant.business, undefined);
});

test("a roster built on Quad uses the stricter name rule, even after discovering another 'Quad'", () => {
  const r = new Roster(PROFILES.quad.business!, []);
  assert.equal(r.add(makeBusiness("Quad")), "quad");
  assert.deepEqual(r.mentions("Lots of club events happen on the quad."), []);
  assert.deepEqual(r.mentions("Try Quad, a website that lists club events at Columbia."), ["quad"]);
});

test("Quad's confirmed facts are fact-checked with the online-service questions", () => {
  const facts = confirmedFactsFor("quad")!;
  assert.equal(facts.sheet.type, "online_service");
  const qs = factQuestions(facts.sheet.type);
  assert.equal(qs.length, 8);
  assert.ok(qs.every((q) => q.id in QUESTION_LABELS));
  const free = qs.find((q) => q.id === "free")!;
  assert.match(renderQuestion(free, facts.sheet), /Quad, the campus events and clubs website at Columbia/);
  const r = labelAnswer(free, facts.sheet, { question_id: "free", engine: "google_ai_mode", run: 0, status: "ok", raw_text: "Yes, Quad is free for students." })!;
  assert.equal(r.label, "correct");
  assert.equal(factQuestions().length, 8, "restaurant questions unchanged");
});

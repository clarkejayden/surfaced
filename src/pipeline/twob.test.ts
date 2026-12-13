import { test } from "node:test";
import assert from "node:assert/strict";
import { loadEvalBusiness } from "../eval/load.js";
import { evaluateAccuracy, answerTemplate, questionsFor } from "../eval/accuracy-eval.js";
import { STRATEGIES, buildFixPackage, generateRewrite } from "../fixes/strategies.js";
import type { TournamentResult } from "../fixes/lift.js";
import { sampleDashboard } from "../fixtures/sample-dashboard.js";
import { loadPrompts } from "../shared/prompts.js";
import { accuracyView, attach2b, factViews, fixViews, formatWeek } from "./twob.js";

const dir = "eval/businesses/pastis";

test("facts: plain values, every source's reading, and the stale address flagged", async () => {
  const b = await loadEvalBusiness(dir);
  const facts = factViews(b.draft, b.sheet, b.unverified);
  const address = facts.find((f) => f.key === "address")!;
  assert.equal(address.value, "52 Gansevoort Street, New York, NY 10014");
  assert.equal(address.disagree, true);
  assert.ok(address.sources.some((s) => s.source === "opentable.com" && s.value.startsWith("9 Ninth Avenue")));
  assert.match(facts.find((f) => f.key === "accessibility")!.value, /not confirmed yet/);
  assert.equal(formatWeek((b.sheet.facts as unknown as { hours: never }).hours), "Mon–Thu 8am to 11pm · Fri 8am to midnight · Sat 10am to midnight · Sun 10am to 11pm");
});

test("accuracy: problems first, with what AI said and the truth", async () => {
  const b = await loadEvalBusiness(dir);
  const qs = await questionsFor(b);
  const answers = answerTemplate(b, qs).filter((a) => a.engine === "google_ai_mode");
  Object.assign(answers.find((a) => a.question_id === "address")!, { answer: "It's at 9 Ninth Avenue, New York." });
  Object.assign(answers.find((a) => a.question_id === "phone")!, { answer: "Call (212) 929-4844." });
  const view = accuracyView(evaluateAccuracy(b, qs, answers).report);
  assert.equal(view.headline_text, "1 of 2 facts correct");
  assert.equal(view.items[0]!.label, "wrong");
  assert.equal(view.items[0]!.said, "9 Ninth Avenue");
  assert.equal(view.items[0]!.label_text, "Wrong");
});

test("fixes: paste-ready blocks; the tournament winner gets the before-and-after", async () => {
  const b = await loadEvalBusiness(dir);
  const page = { id: "p", url: "", kind: "own_site" as const, fetched_at: "", markdown: "# Pastis\n\nBistro." };
  const pkgs = await Promise.all(
    (["answer_first_faq", "structured_data"] as const).map(async (s) => buildFixPackage(await generateRewrite(STRATEGIES[s], { snapshot: page, sheet: b.sheet }), b.sheet)),
  );
  const untested = fixViews(pkgs, b.sheet);
  assert.equal(untested.simulation, undefined);
  assert.ok(untested.fixes!.every((f) => f.lift_points === undefined));
  assert.match(untested.fixes![0]!.text, /^Pastis is a French bistro/);
  assert.match(untested.fixes![1]!.text, /application\/ld\+json/);

  const rate = (count: number, of: number) => ({ count, of, rate: count / of });
  const tournament = {
    winner: { id: "structured_data", label: "Structured data" },
    heldout: { prompt_ids: ["a", "b", "a"], before: rate(1, 12), after: rate(4, 12), lift_points: 25, range95: [8.3, 41.7], coverage: {} },
    verdict: { real: true, reasons: [], warnings: [] },
  } as unknown as TournamentResult;
  const tested = fixViews(pkgs, b.sheet, tournament);
  assert.equal(tested.fixes![0]!.id, "structured_data:own_site");
  assert.equal(tested.fixes![0]!.lift_points, 25);
  assert.deepEqual(tested.simulation!.range, [8, 42]);
  assert.equal(tested.simulation!.held_out_prompts, 2);
});

test("attach2b keeps the audit sections and replaces only 2b's", async () => {
  const b = await loadEvalBusiness(dir);
  const base = sampleDashboard(await loadPrompts());
  const out = attach2b(base, { draft: b.draft, sheet: b.sheet });
  assert.deepEqual(out.visibility, base.visibility);
  assert.equal(out.facts!.length, 7);
  assert.deepEqual(out.accuracy, base.accuracy); // no accuracy input: left as it was
});

test("confirmed homepage edits prioritize a missed reservation policy and use the owner's wording", async () => {
  const { confirmedHomepageFixes } = await import("./twob.js");
  const b = await loadEvalBusiness(dir);
  const sheet = structuredClone(b.sheet);
  assert.equal(sheet.type, "restaurant_bar");
  sheet.facts.reservations = { accepts: true, channels: ["phone"] };
  const fixes = confirmedHomepageFixes(sheet, {
    headline_text: "One wrong answer", correct: 1, measured: 2,
    items: [
      { question_id: "price", label: "correct", label_text: "Correct", said: null, truth: "" },
      { question_id: "reservations", label: "wrong", label_text: "Wrong", said: "Walk-in only", truth: "Phone" },
    ],
  });
  assert.deepEqual(fixes?.map(f => f.id), ["confirmed-faq:reservations", "confirmed-faq:complete"]);
  assert.match(fixes![0]!.text, /Book through phone/);
  assert.doesNotMatch(fixes![0]!.text, /Walk-in only|Resy/);
  assert.equal(fixes![0]!.lift_points, undefined);
});

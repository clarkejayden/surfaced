import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAccuracy, answerTemplate, questionsFor } from "./accuracy-eval.js";
import { runPlanted } from "./rewrite-eval.js";
import { loadEvalBusiness, loadPages } from "./load.js";

const dir = "eval/businesses/pastis";

test("the Pastis test business loads, with the stale OpenTable address flagged as a disagreement", async () => {
  const b = await loadEvalBusiness(dir);
  assert.equal(b.sheet.type, "restaurant_bar");
  assert.equal(b.draft.fields.address!.disagreement, true);
  assert.deepEqual((b.sheet.facts as { address: { number: string } }).address.number, "52");
  assert.equal((await loadPages(b))[0]!.kind, "own_site");
});

test("accuracy eval compares automatic labels with hand labels and skips unverified facts", async () => {
  const b = await loadEvalBusiness(dir);
  const qs = await questionsFor(b);
  const answers = answerTemplate(b, qs).filter((a) => a.engine === "google_ai_mode");
  const fill = (id: string, answer: string, my_label: string) => Object.assign(answers.find((a) => a.question_id === id)!, { answer, my_label });
  fill("address", "Pastis is at 52 Gansevoort St, New York, NY 10014.", "correct");
  fill("phone", "You can call them at (212) 929-4844.", "correct");
  fill("hours_close_fri", "On Fridays Pastis closes at 1am.", "wrong");
  fill("reservations", "Yes, reservations are on OpenTable.", "correct"); // a person missing that it's Resy
  fill("accessibility", "Yes, it is wheelchair accessible.", "correct"); // unverified: skipped
  const e = evaluateAccuracy(b, qs, answers);
  assert.equal(e.skipped_unverified, 1);
  assert.equal(e.agreement.compared, 4);
  assert.equal(e.agreement.agreed, 3);
  assert.equal(e.confusion.wrong!.correct, 1);
});

test("planted claims: invented values are removed and supported ones kept", async () => {
  const b = await loadEvalBusiness(dir);
  const own = (await loadPages(b))[0]!.markdown;
  const r = runPlanted(
    [
      { text: "We close at 2am on Fridays.", should_remove: true, why: "" },
      { text: "Moules Frites is $29.", should_remove: false, why: "" },
    ],
    b.sheet,
    own,
  );
  assert.equal(r.caught, 1);
  assert.equal(r.wrongly_removed, 0);
});

test("the Quad partner sheet loads as an online service, with team-confirmed facts filled and the two contact emails flagged", async () => {
  const b = await loadEvalBusiness("eval/businesses/quad");
  assert.equal(b.sheet.type, "online_service");
  const f = b.sheet.facts as unknown as Record<string, unknown>;
  assert.equal(f.website, "joinquad.ai");
  assert.equal(f.official, false);
  assert.equal(f.free, true);
  assert.equal(f.lists_deadlines, true);
  assert.equal(f.mobile_app, false);
  assert.equal(f.contact_email, "support@join-quad.com");
  assert.deepEqual((f.signup as { channels: string[] }).channels, ["university_email", "google"]);
  assert.equal(b.draft.fields.contact_email!.disagreement, true);
  assert.equal(b.unverified.size, 0);
  assert.equal((await loadPages(b))[0]!.kind, "own_site");
  const qs = await questionsFor(b);
  assert.equal(qs.length, 9);
  assert.equal(answerTemplate(b, qs)[0]!.question, "What is Quad, the campus events and clubs website at Columbia?");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmFactSheet, draftFactSheet, normalizeStreet } from "./factsheet.js";
import { extractCloseTime, extractPhone, extractPriceRange, extractBoolean } from "./extract.js";
import { labelAnswer, loadAccuracyQuestions, renderQuestion, summarizeAccuracy, type AccuracyAnswer } from "./score.js";
import { demoFactSheet as sheet, demoReadings } from "../fixtures/demo.js";

const ans = (question_id: string, raw_text: string, over: Partial<AccuracyAnswer> = {}): AccuracyAnswer => ({
  question_id,
  engine: "chatgpt",
  run: 0,
  raw_text,
  status: "ok",
  ...over,
});

test("draftFactSheet picks the majority, flags disagreement, and confirm fills gaps", () => {
  const { facts: _x, confirmed_at: _c, ...biz } = sheet;
  const draft = draftFactSheet(biz, demoReadings);
  assert.equal(draft.fields.hours.disagreement, true); // Yelp says Friday closes at 23:00
  assert.equal((draft.fields.hours.value!.fri as { close: string }).close, "00:00");
  assert.equal(draft.fields.phone.disagreement, false); // same digits, different formatting
  assert.equal(draft.fields.price.value, undefined);
  assert.throws(() => confirmFactSheet(draft), /price, menu/);
  const confirmed = confirmFactSheet(draft, {
    price: sheet.facts.price,
    menu: sheet.facts.menu,
    reservations: sheet.facts.reservations,
  });
  assert.ok(confirmed.confirmed_at);
});

test("normalizeStreet unifies common spellings", () => {
  assert.equal(normalizeStreet("West 14th Street"), normalizeStreet("W. 14 St"));
});

test("extractors pull typed values", () => {
  assert.equal(extractPhone("Call them at (212) 555-0142."), "2125550142");
  assert.equal(extractCloseTime("On Fridays it's open from 5pm to midnight."), 0);
  assert.equal(extractCloseTime("It closes at 11:30 PM on Friday."), 23 * 60 + 30);
  assert.deepEqual(extractPriceRange("Mains run $25–$38."), [25, 38]);
  assert.deepEqual(extractPriceRange("It's a $$$ spot.", { $$$: [30, 60] }), [30, 60]);
  assert.equal(extractBoolean("No, it doesn't have vegetarian mains.", /vegetarian/), false);
  assert.equal(extractBoolean("The menu offers several vegetarian dishes.", /vegetarian/), true);
});

test("questions render with name and area", async () => {
  const qs = await loadAccuracyQuestions();
  const phone = qs.find((q) => q.id === "phone")!;
  assert.equal(renderQuestion(phone, sheet), "What's the phone number for Harbor Test Kitchen in the Meatpacking District?");
});

test("labelAnswer: correct, wrong, hedged, and outdated only with matching evidence", async () => {
  const qs = await loadAccuracyQuestions();
  const q = (id: string) => qs.find((x) => x.id === id)!;

  assert.equal(labelAnswer(q("hours_close_fri"), sheet, ans("hours_close_fri", "It's open until midnight on Fridays."))!.label, "correct");
  assert.equal(labelAnswer(q("hours_open_mon"), sheet, ans("hours_open_mon", "It is closed on Mondays."))!.label, "correct");
  assert.equal(labelAnswer(q("phone"), sheet, ans("phone", "I couldn't find a phone number; check their website."))!.label, "missing_or_hedged");
  assert.equal(labelAnswer(q("reservations"), sheet, ans("reservations", "Yes, book through OpenTable."))!.label, "wrong");
  assert.equal(labelAnswer(q("price"), sheet, ans("price", "Expect around $35 for a main."))!.label, "correct");

  const wrongFri = ans("hours_close_fri", "It closes at 11pm on Friday.");
  assert.equal(labelAnswer(q("hours_close_fri"), sheet, wrongFri)!.label, "wrong");
  const yelp = { kind: "outdated" as const, source_url: "https://www.yelp.com/biz/x", paragraph: "Fri 5:00 PM - 11:00 PM" };
  assert.equal(labelAnswer(q("hours_close_fri"), sheet, wrongFri, yelp)!.label, "outdated");
  const unrelated = { ...yelp, paragraph: "Fri 5:00 PM - 10:00 PM" };
  assert.equal(labelAnswer(q("hours_close_fri"), sheet, wrongFri, unrelated)!.label, "wrong");

  assert.equal(labelAnswer(q("identity"), sheet, ans("identity", "A seafood spot.")), null);
});

test("summarizeAccuracy: modal label per fact, ties go to the worse label, errors skipped", async () => {
  const qs = await loadAccuracyQuestions();
  const phone = qs.find((x) => x.id === "phone")!;
  const results = [
    labelAnswer(phone, sheet, ans("phone", "212-555-0142", { run: 0 }))!,
    labelAnswer(phone, sheet, ans("phone", "212-555-9999", { run: 1 }))!,
    labelAnswer(phone, sheet, ans("phone", "", { run: 2, status: "error" }))!,
  ];
  const report = summarizeAccuracy(results);
  assert.equal(report.facts[0]!.label, "wrong");
  assert.equal(report.facts[0]!.scored, 2);
  assert.equal(report.headline_text, "0 of 1 facts correct");
});

test("an unconfirmed sheet is refused", async () => {
  const qs = await loadAccuracyQuestions();
  const { confirmed_at: _c, ...unconfirmed } = sheet;
  assert.throws(() => labelAnswer(qs[1]!, unconfirmed, ans("address", "100 Example St")), /not confirmed/);
});

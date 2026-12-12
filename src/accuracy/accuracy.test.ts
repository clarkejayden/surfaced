import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmFactSheet, draftFactSheet, normalizeStreet } from "./factsheet.js";
import { extractCloseTime, extractPhone, extractPriceRange, extractBoolean, extractOpenOrClosed, extractReservations, rangeMinutes } from "./extract.js";
import { labelAnswer, loadAccuracyQuestions, renderQuestion, summarizeAccuracy, type AccuracyAnswer } from "./score.js";
import { demoFactSheet as sheet, demoOnlineService as online, demoReadings } from "../fixtures/demo.js";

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
  assert.equal(draft.fields.hours!.disagreement, true); // Yelp says Friday closes at 23:00
  assert.equal((draft.fields.hours!.value as typeof sheet.facts.hours).fri.closed, false);
  assert.equal(((draft.fields.hours!.value as typeof sheet.facts.hours).fri as { close: string }).close, "00:00");
  assert.equal(draft.fields.phone!.disagreement, false); // same digits, different formatting
  assert.equal(draft.fields.price!.value, undefined);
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

// ---------- online services (shaped like Quad) ----------

test("online-service questions render with descriptor and affiliation", async () => {
  const qs = await loadAccuracyQuestions("online_service");
  assert.equal(qs.length, 9);
  const official = qs.find((q) => q.id === "official")!;
  assert.equal(
    renderQuestion(official, online),
    "Is Clubhouse Test, the student club website at Columbia, an official Columbia University service?",
  );
});

test("online-service answers are labelled by type-specific rules", async () => {
  const qs = await loadAccuracyQuestions("online_service");
  const q = (id: string) => qs.find((x) => x.id === id)!;
  const label = (id: string, text: string) => labelAnswer(q(id), online, ans(id, text))!.label;

  assert.equal(label("website", "You can find it at https://www.clubhousetest.example/clubs."), "correct");
  assert.equal(label("website", "It's at clubhouse.columbia.edu."), "wrong");
  assert.equal(label("official", "No, it's an independent, student-run site."), "correct");
  assert.equal(label("official", "Clubhouse Test is Columbia's official club portal."), "wrong");
  assert.equal(label("free", "Yes, it's free for students."), "correct");
  assert.equal(label("signup", "Sign up with your Columbia email (UNI)."), "correct");
  assert.equal(label("signup", "Download the app from the App Store."), "wrong");
  assert.equal(label("deadlines", "Yes, it shows application deadlines for each club."), "correct");
  assert.equal(label("events", "It lists upcoming club events."), "correct");
  assert.equal(label("mobile_app", "It's web only; there is no mobile app."), "correct");
  assert.equal(label("mobile_app", "Yes, it's on the App Store."), "wrong");
  assert.equal(label("contact", "Email hello@clubhousetest.example."), "correct");
  assert.equal(label("contact", "I'm not sure; check their website."), "missing_or_hedged");
});

test("online-service draft uses its own fact keys and confirms", () => {
  const { facts, confirmed_at: _c, ...biz } = online;
  const draft = draftFactSheet(biz, [
    { source: "own_site", url: "https://clubhousetest.example", fetched_at: "", facts: { website: "https://www.clubhousetest.example/", official: false } },
    { source: "other", url: "https://reddit.example/r/x", fetched_at: "", facts: { website: "clubhousetest.example", official: true } },
  ]);
  assert.equal(draft.fields.website!.disagreement, false); // same domain after normalising
  assert.equal(draft.fields.official!.disagreement, true);
  assert.equal(draft.fields.official!.value, false); // own site wins the tie for online services
  assert.equal(draft.fields.address, undefined);
  const confirmed = confirmFactSheet(draft, facts);
  assert.equal(confirmed.type, "online_service");
});

test("real-answer regressions from the Pastis eval", () => {
  // Meal periods: the day runs from the first open to the last close.
  assert.deepEqual(
    extractOpenOrClosed("Yes, open on Mondays.\n- Breakfast: 8:00 AM – 11:00 AM\n- Lunch: 11:30 AM – 3:00 PM\n- Dinner: 5:00 PM – 11:00 PM"),
    { closed: false, open: 480, close: 1380 },
  );
  // Several days listed: only Monday's line counts.
  assert.deepEqual(
    extractOpenOrClosed("Hours: Monday–Thursday 8:00 AM – 11:00 PM\nFriday 8:00 AM – 12:00 AM"),
    { closed: false, open: 480, close: 1380 },
  );
  // "between $26 and $46" is the main range, not the steaks after it.
  assert.deepEqual(extractPriceRange("Mains cost between $26 and $46, with steaks running higher ($68 to $74)."), [26, 46]);
  // ChatGPT round 2: range written without $, followed by a menu table with $68/$74 outliers.
  assert.deepEqual(extractPriceRange("A main costs around 35–45 per person.\nMoules Frites | $29\nFilet Mignon | $68\nLobster Frites | $74"), [35, 45]);
  assert.deepEqual(extractPriceRange("Open 8:00–11:00 AM. Call (212) 929-4844. Mains $29, $41, $46."), [29, 46]);
  assert.deepEqual(extractPriceRange("Dinner 5-11pm, mains $29 to $46"), [29, 46]);
});

test("real-answer regressions from the ChatGPT Pastis answers", () => {
  // AM/PM named once applies to both ends.
  assert.deepEqual(
    extractOpenOrClosed("Yes, open on Mondays.\n* Breakfast: 8:00–11:00 AM\n* Midday: 3:00–5:00 PM\n* Dinner: 5:00–11:00 PM"),
    { closed: false, open: 480, close: 1380 },
  );
  assert.deepEqual(rangeMinutes("11:00", "2:00 PM"), [660, 840]);
  // A walk-in tip does not cancel a clear yes.
  assert.equal(extractReservations("Yes! It accepts reservations on Resy.\n* Walk-ins: bar seating is first-come, first-served.").accepts, true);
  assert.equal(extractReservations("Bar seating is first-come, first-served.").accepts, false);
  assert.equal(extractReservations("Yes, but it's walk-ins only.").accepts, false);
});

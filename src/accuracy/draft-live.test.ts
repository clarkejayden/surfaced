import assert from "node:assert/strict";
import { test } from "node:test";
import { draftForBusiness, listingReading, websiteReading } from "./draft-live.js";
import { confirmFactSheet } from "./factsheet.js";

const at = "2026-12-12T00:00:00Z";

test("the Google listing gives address and phone, and skips placeholders", () => {
  const r = listingReading({ address: "52 Gansevoort St, New York, NY 10014", phone: "(212) 929-4844" }, "https://maps", at)!;
  assert.equal(r.source, "google_business_profile");
  assert.deepEqual((r.facts as { address: { number: string } }).address.number, "52");
  assert.equal(listingReading({ phone: "Add phone number" }, "https://maps", at), null);
});

test("the website gives what it states: reservations, vegetarian, wheelchair, a full week of hours", () => {
  const week = "Monday 5pm - 11pm\nTuesday 5pm - 11pm\nWednesday 5pm - 11pm\nThursday 5pm - 11pm\nFriday 5pm - 12am\nSaturday 5pm - 12am\nSunday closed";
  const r = websiteReading(`${week}\nBook on Resy. Vegetarian dishes daily. Wheelchair accessible entrance.`, "https://example.com", at)!;
  const f = r.facts as Record<string, unknown>;
  assert.deepEqual(f.menu, { vegetarian_options: true });
  assert.deepEqual(f.accessibility, { wheelchair: true });
  assert.equal((f.reservations as { accepts: boolean }).accepts, true);
  assert.deepEqual((f.hours as Record<string, unknown>).sun, { closed: true });
  assert.deepEqual((f.hours as Record<string, unknown>).mon, { closed: false, open: "17:00", close: "23:00" });
});

test("fields no source gave stay empty, and confirming needs them all", () => {
  const draft = draftForBusiness({ id: "new_place", name: "New Place" }, "the Meatpacking District", { place: { address: "1 Example St, New York, NY 10014", phone: "(212) 555-0142" } });
  assert.equal(draft.fields.address!.value !== undefined, true);
  assert.equal(draft.fields.hours!.value, undefined);
  assert.throws(() => confirmFactSheet(draft), /hours/);
});

test("listing and website disagreeing on the phone is flagged", () => {
  const draft = draftForBusiness({ id: "p", name: "P" }, "x", { place: { phone: "(212) 929-4844" }, site: { url: "https://p.example", markdown: "Call us: (212) 555-0000" } });
  assert.equal(draft.fields.phone!.disagreement, true);
});

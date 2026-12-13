import assert from "node:assert/strict";
import { test } from "node:test";
import { draftForBusiness, listingReading, websiteReading } from "./draft-live.js";
import { extractPhones } from "./extract.js";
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

test("website phone: the listing's number wins over others on the page (hotel footer case)", () => {
  const site = "Reservations 473-463-2773 · Bangkok +66 2085 8888 · The Standard Grill (212) 645-4100";
  assert.equal((websiteReading(site, "https://x.example", at, "2126454100")?.facts as { phone?: string } | undefined)?.phone, "2126454100");
  // No listing to go by: the number mentioned most often.
  const twice = "Call 646-555-0100. Events: 212-645-4100. Questions? 646-555-0100";
  assert.equal((websiteReading(twice, "https://x.example", at)?.facts as { phone?: string } | undefined)?.phone, "6465550100");
});

test("extractPhones skips foreign numbers and impossible US ones", () => {
  assert.deepEqual(extractPhones("+66 208 555 8888 · 012-345-6789 · +1 (212) 929-4844"), ["2129294844"]);
});

test("a draft built from listing and site doesn't flag a phone the site also lists", () => {
  const d = draftForBusiness({ id: "sg", name: "SG" }, "the Meatpacking District", {
    place: { address: "848 Washington St, New York, NY 10014", phone: "(212) 645-4100" },
    site: { url: "https://x.example", markdown: "Book: 473-463-2773. Grill: (212) 645-4100. 848 Washington Street" },
  });
  assert.equal(d.fields.phone?.disagreement, false);
});

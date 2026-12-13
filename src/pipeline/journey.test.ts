import assert from "node:assert/strict";
import { test } from "node:test";
import { currentStep, needsVerify, pageHas, readyToRecheck, recheckAt, verifyJourney, type Checkers, type Journey } from "./journey.js";

const t0 = new Date("2026-12-13T12:00:00Z");
const later = (days: number) => new Date(t0.getTime() + days * 86_400_000);
const base: Journey = {
  business_id: "joes_pizza",
  business_name: "Joe's Pizza",
  change: "Added late-night hours to the homepage",
  url: "https://www.joespizzanyc.com/",
  phrase: "open until 4am",
  changed_at: t0.toISOString(),
};
const checkers = (page: string | null, results: string[]): Checkers => ({ fetchPage: async () => page, searchGoogle: async () => results });

test("the owner's words are found on the page, case and punctuation aside", () => {
  assert.equal(pageHas("Hours: OPEN until 4AM, every day!", "open until 4am"), true);
  assert.equal(pageHas("Open until 2am", "open until 4am"), false);
  assert.equal(pageHas("anything", "  "), false);
});

test("a change goes live, then Google has it, then the re-check is due", async () => {
  assert.equal(currentStep(null), "change");

  // Not on the page yet: stays at "live", and Google isn't searched.
  let searched = 0;
  let j = await verifyJourney(base, { fetchPage: async () => "Open until 2am", searchGoogle: async () => (searched++, []) }, t0);
  assert.deepEqual([currentStep(j), j.live?.ok, searched], ["live", false, 0]);

  // On the page, but Google hasn't got it: waiting on Google, re-check pencilled in a week out.
  j = await verifyJourney(j, checkers("We're open until 4am", ["https://www.yelp.com/biz/joes"]), later(1));
  assert.deepEqual([currentStep(j), j.live?.ok, j.indexed?.ok], ["google", true, false]);
  assert.equal(readyToRecheck(j, later(1)), false);
  assert.equal(recheckAt(j), later(7).toISOString());

  // Google finds the words on the site: the re-check is due now.
  j = await verifyJourney(j, checkers("We're open until 4am", ["https://joespizzanyc.com/hours"]), later(3));
  assert.deepEqual([currentStep(j), readyToRecheck(j, later(3))], ["recheck", true]);
  assert.equal(recheckAt(j), later(3).toISOString());

  j = { ...j, rechecked_at: later(3).toISOString() };
  assert.deepEqual([currentStep(j), readyToRecheck(j, later(4)), needsVerify(j, later(4))], ["done", false, false]);
});

test("without words to search for, the re-check waits a week", async () => {
  const j = await verifyJourney({ ...base, phrase: undefined }, checkers("any page", []), t0);
  assert.equal(j.live?.ok, true);
  assert.equal(j.indexed, undefined, "Google can't be checked without words");
  assert.equal(currentStep(j), "google");
  assert.equal(readyToRecheck(j, later(6)), false);
  assert.equal(readyToRecheck(j, later(7)), true);
});

test("we look again once a day, not every hour", async () => {
  const j = await verifyJourney(base, checkers(null, []), t0);
  assert.equal(j.live?.ok, false, "page didn't load");
  assert.equal(needsVerify(j, new Date(t0.getTime() + 3_600_000)), false);
  assert.equal(needsVerify(j, later(1)), true);
});

test("words Google already had before the change don't count as Google reading it", async () => {
  // "Pastis" was on the site long before: Google finds it seconds after the owner says they changed something.
  const j = await verifyJourney({ ...base, url: "https://pastisnyc.com/", phrase: "Pastis" }, checkers("Pastis, a French bistro", ["https://pastisnyc.com/"]), t0);
  assert.deepEqual(j.indexed, { ok: false, at: t0.toISOString(), already: true });
  assert.equal(currentStep(j), "google");
  assert.equal(readyToRecheck(j, later(1)), false);
  // A day later the same old words are still found: that still isn't the change.
  const again = await verifyJourney(j, checkers("Pastis, a French bistro", ["https://pastisnyc.com/"]), later(1));
  assert.equal(again.indexed?.ok, false);
  assert.equal(needsVerify(again, later(2)), false, "nothing left to look for");
  assert.equal(readyToRecheck(again, later(7)), true, "the week's wait still applies");
});

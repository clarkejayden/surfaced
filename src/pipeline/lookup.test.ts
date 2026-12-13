import assert from "node:assert/strict";
import { test } from "node:test";
import { kindFromCategory, lookupBusiness, pickCandidates } from "./lookup.js";

test("the Maps category says what kind of check a place gets", () => {
  assert.equal(kindFromCategory("French restaurant"), "restaurant");
  assert.equal(kindFromCategory("Grill"), "restaurant");
  assert.equal(kindFromCategory("Wine bar"), "restaurant");
  assert.equal(kindFromCategory("Amusement center"), "experience");
  assert.equal(kindFromCategory("Escape room center"), "experience");
  assert.equal(kindFromCategory("Night club"), null, "unclear: ask");
  assert.equal(kindFromCategory("Event venue & bar"), null, "both: ask");
  assert.equal(kindFromCategory(undefined), null);
});

test("candidates are the close name matches, best first", () => {
  const places = [
    { position: 1, name: "Beat The Bomb Brooklyn", category: "Amusement center", address: "255 Water St, Brooklyn, NY 11201" },
    { position: 2, name: "Brooklyn Escape Room", category: "Escape room center" },
    { position: 3, name: "Beat The Bomb Manhattan", category: "Amusement center" },
  ];
  const c = pickCandidates("Beat The Bomb", places);
  assert.deepEqual(c.map((x) => x.name), ["Beat The Bomb Brooklyn", "Beat The Bomb Manhattan"]);
  assert.equal(c[0]!.kind, "experience");
});

test("Quad is known: no search, no questions", async () => {
  const r = await lookupBusiness("joinquad.ai");
  assert.equal(r.candidates.length, 1);
  assert.equal(r.candidates[0]!.kind, "quad");
});

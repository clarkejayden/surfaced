import assert from "node:assert/strict";
import { test } from "node:test";
import { autoAliases, extractCandidateNames, isLocatedName, makeBusiness, Roster } from "./roster.js";

test("a name with its location added on is the same business", () => {
  assert.equal(isLocatedName("Joe's Pizza on Carmine Street", "Joe's Pizza"), true);
  assert.equal(isLocatedName("Joe’s Pizza at 7 Carmine St", "Joe's Pizza"), true, "curly apostrophe");
  assert.equal(isLocatedName("Bleecker Street Pizza - West Village", "Bleecker Street Pizza"), true);
  assert.equal(isLocatedName("Joe's Pizza (Carmine St)", "Joe's Pizza"), true);
  assert.equal(isLocatedName("Joe's Pizzeria", "Joe's Pizza"), false, "a different name");
  assert.equal(isLocatedName("Pizza on Bleecker", "Pizza"), false, "one-word bases are too generic");
  assert.equal(isLocatedName("Joe's Pizza", "Joe's Pizza"), false);
});

test("AI naming the business with its street counts as the business, not a rival", () => {
  const roster = new Roster(makeBusiness("Joe's Pizza"), [makeBusiness("Bleecker Street Pizza")]);
  const me = roster.targetId;
  assert.equal(roster.add(makeBusiness("Joe's Pizza on Carmine Street")), me);
  assert.notEqual(roster.add(makeBusiness("John's of Bleecker Street")), me);
  const named = roster.mentions("Try Joe's Pizza on Carmine Street, or Bleecker Street Pizza nearby.");
  assert.deepEqual(named.filter((id) => id === me).length, 1, "named once, as you");
  assert.equal(roster.all().filter((b) => /joe/i.test(b.name)).length, 1);
});

test("a borough or neighbourhood on the end is the same business: Beat The Bomb Brooklyn is Beat The Bomb", () => {
  assert.ok(autoAliases("Beat The Bomb Brooklyn").includes("Beat The Bomb"));
  const r = new Roster(makeBusiness("Beat The Bomb Brooklyn"), [makeBusiness("Beat The Bomb — DUMBO")]);
  assert.equal(r.all().length, 1, "the DUMBO listing merges into the business instead of beating it");
});

test("headings and bare neighbourhoods aren't rivals, but names that start with those words still are", () => {
  const md = ["- **Where**: DUMBO", "- **Booking**: online", "- **DUMBO**: by the bridge", "- **Time Out Market**: food hall", "- **Area 53**: laser tag"].join("\n");
  assert.deepEqual(extractCandidateNames(md), ["Time Out Market", "Area 53"]);
});

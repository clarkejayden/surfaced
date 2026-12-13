import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocatedName, makeBusiness, Roster } from "./roster.js";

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

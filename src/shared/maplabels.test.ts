import assert from "node:assert/strict";
import { test } from "node:test";
import { labelWidth, placeLabels, type LabelPin } from "./maplabels.js";

const pin = (id: string, x: number, y: number, text = id): LabelPin => ({ id, x, y, w: labelWidth(text), h: 20, dot: 12 });

test("a label goes right of its pin when there's room", () => {
  assert.deepEqual([...placeLabels([pin("a", 100, 100)], 600, 300)], [["a", "right"]]);
});

test("close pins get labels on different sides instead of hiding them", () => {
  // Two pins side by side: the first takes the right; the second can't, so it goes left.
  const sides = placeLabels([pin("Sirrah", 300, 150), pin("Petite Boucherie", 290, 152)], 600, 300);
  assert.equal(sides.get("Sirrah"), "right");
  assert.ok(sides.has("Petite Boucherie"), "still labelled");
  assert.notEqual(sides.get("Petite Boucherie"), "right");
});

test("labels stay inside the map, and are left off when no side has room", () => {
  // At the right edge, the label flips to the left.
  assert.equal(placeLabels([pin("Edge", 590, 150)], 600, 300).get("Edge"), "left");
  // Five pins stacked on one spot: not all can be named, none overlap.
  const stack = ["a", "b", "c", "d", "e"].map((id) => pin(id, 300, 150, "A long restaurant name"));
  const sides = placeLabels(stack, 600, 300);
  assert.ok(sides.size >= 2 && sides.size < 5);
});

test("priority order and the cap decide who's named; space to avoid is avoided", () => {
  const sides = placeLabels([pin("you", 100, 100), pin("ai", 400, 200), pin("nearby", 450, 250)], 600, 300, 2);
  assert.deepEqual([...sides.keys()], ["you", "ai"]);
  // The map's key sits top left: a label there moves.
  const key = { x: 0, y: 0, w: 200, h: 40 };
  assert.notEqual(placeLabels([pin("k", 30, 20)], 600, 300, Infinity, [key]).get("k"), "right");
});

test("an important pin's name may cover a nearby-only pin; nearby-only names may not", () => {
  // A nearby-only pin sits where the AI pick's name would go on the right.
  const ai = pin("Boucherie West Village", 300, 150);
  const nearby = { ...pin("Nearby", 330, 150), soft: true };
  assert.equal(placeLabels([ai, nearby], 600, 300).get("Boucherie West Village"), "right");
  // Without the soft flag it has to move.
  assert.notEqual(placeLabels([ai, { ...nearby, soft: false }], 600, 300).get("Boucherie West Village"), "right");
  // A soft pin's own name still keeps off other pins.
  const sides = placeLabels([{ ...pin("a", 300, 150), soft: true }, { ...pin("b", 330, 150), soft: true }], 600, 300);
  assert.notEqual(sides.get("a"), "right");
});

test("the place AI picks most is always named, on the side that covers least", () => {
  // Boxed in by four important pins: an ordinary pin gets no name...
  const around = [pin("n", 300, 120), pin("s", 300, 180), pin("e", 360, 150), pin("w", 240, 150)];
  const boxed = pin("Boucherie West Village", 300, 150);
  assert.equal(placeLabels([...around, boxed], 600, 300).has("Boucherie West Village"), false);
  // ...but the top pick always gets one, even past the cap.
  const sides = placeLabels([...around, { ...boxed, must: true }], 600, 300, 4);
  assert.ok(sides.has("Boucherie West Village"));
});

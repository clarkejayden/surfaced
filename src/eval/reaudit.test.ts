import assert from "node:assert/strict";
import { test } from "node:test";
import { change, rates, verdict } from "./reaudit.js";
import type { Scored } from "./real-variance.js";

const row = (prompt: string, run: number, named: string[], ok = true): Scored =>
  ({ day: "d", engine: "google_ai_mode", prompt, run, ok, named, sites: [] });

test("rates count ok answers only, per question", () => {
  const r = rates([row("a", 0, ["x"]), row("a", 1, []), row("a", 2, ["x"], false), row("b", 0, [])], "x");
  assert.equal(r.get("a"), 0.5);
  assert.equal(r.get("b"), 0);
});

test("change is the mean per-question difference in points, over shared questions", () => {
  const qs = Array.from({ length: 20 }, (_, i) => `q${i}`);
  const before = qs.flatMap((q) => [0, 1, 2].map((r) => row(q, r, [])));
  const after = qs.flatMap((q, i) => [0, 1, 2].map((r) => row(q, r, i < 10 ? ["x"] : [])));
  const c = change(before, [...after, row("extra", 0, ["x"])], "x", 500);
  assert.equal(c.questions, 20);
  assert.equal(c.points, 50);
  assert.ok(c.low > 20 && c.high <= 80);
  assert.equal(verdict(c), "gain");
});

test("verdict needs a range clear of zero, at least 5 points, and more than no-change drift", () => {
  assert.equal(verdict({ points: 4, low: 1, high: 7 }), "normal variation");
  assert.equal(verdict({ points: 12, low: -1, high: 25 }), "normal variation");
  assert.equal(verdict({ points: 12, low: 4, high: 20 }), "gain");
  assert.equal(verdict({ points: 12, low: 4, high: 20 }, { low: -5, high: 15 }), "normal variation");
  assert.equal(verdict({ points: -12, low: -20, high: -4 }, { low: -3, high: 3 }), "loss");
});

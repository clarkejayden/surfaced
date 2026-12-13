import { test } from "node:test";
import assert from "node:assert/strict";
import { checkNoise, pairs, similarity, type Scored } from "./real-variance.js";

const row = (prompt: string, run: number, named: string[], day = "d1", sites: string[] = []): Scored =>
  ({ day, engine: "google_ai_mode", prompt, run, ok: true, named, sites });

test("pairs keep same-question answers, split by same day or a day apart", () => {
  const rows = [row("q1", 0, ["a"]), row("q1", 1, ["a", "b"]), row("q1", 0, ["b"], "d2"), row("q2", 0, ["a"])];
  assert.equal(pairs(rows, false).length, 1);
  assert.equal(pairs(rows, true).length, 2);
  const s = similarity(pairs(rows, false));
  // {a} vs {a,b}: same_names 1/2; named again: a->1, a->1, b->0 = 2/3.
  assert.deepEqual(s, { pairs: 1, same_names: 0.5, named_again: 0.667, sites_again: NaN, identical_name_lists: 0 });
});

test("check noise is zero when runs agree and counts moves when they differ", () => {
  const qs = ["q1", "q2", "q3"];
  const steady = qs.flatMap((q) => [row(q, 0, ["a"]), row(q, 1, ["a"])]);
  assert.deepEqual(checkNoise(steady, "a", [["d1|0", "d1|1"]], qs, 2, 50), { draws: 50, moved_1: 0, moved_2: 0, moved_3: 0, p95: 0 });
  const flips = qs.flatMap((q) => [row(q, 0, ["a"]), row(q, 1, [])]);
  const n = checkNoise(flips, "a", [["d1|0", "d1|1"]], qs, 2, 50);
  assert.equal(n.moved_2, 1);
  assert.equal(n.moved_3, 0);
});

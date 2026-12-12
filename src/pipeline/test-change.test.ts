import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnswerRecord, SimulateFn } from "../shared/types.js";
import { canTestChanges, testChange, TestChangeError } from "./test-change.js";

// Names Pastis only when the owner's homepage contains the edit.
const fake: SimulateFn = async (prompts, set, { engine, orders }) =>
  prompts.flatMap((p, i) =>
    Array.from({ length: orders }, (_, run): AnswerRecord => {
      const home = (set.snapshots["pastis-home~edit"] ?? set.snapshots["pastis-home"])!.markdown;
      const named = home.includes("Open until 2am") && i % 2 === 0;
      return {
        prompt: p.id, run, engine, source: "simulated", snapshot_set_id: set.id, status: "ok",
        businesses_mentioned_in_order: named ? ["pastis"] : ["sirrah"], cited_urls: [], raw_text: "x",
        created_at: new Date().toISOString(),
      };
    }),
  );

test("testChange compares the unchanged and edited homepage with the simulator", async () => {
  assert.ok(canTestChanges("pastis"));
  const r = await testChange({ report: "pastis", text: "Open until 2am on Fridays." }, fake);
  assert.deepEqual(r.before, { count: 0, of: 30 });
  assert.deepEqual(r.after, { count: 15, of: 30 });
  assert.equal(r.lift_points, 50);
  assert.equal(r.predicted, true);
});

test("testChange refuses empty text, unknown reports and a missing model key", async () => {
  await assert.rejects(testChange({ report: "pastis", text: "  " }, fake), (e: TestChangeError) => e.status === 400);
  await assert.rejects(testChange({ report: "nope", text: "hi" }, fake), (e: TestChangeError) => e.status === 404);
  const saved = { a: process.env.ANTHROPIC_API_KEY, c: process.env.CACHE_ONLY };
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CACHE_ONLY;
  await assert.rejects(testChange({ report: "pastis", text: "hi" }), (e: TestChangeError) => e.status === 503);
  if (saved.a !== undefined) process.env.ANTHROPIC_API_KEY = saved.a;
  if (saved.c !== undefined) process.env.CACHE_ONLY = saved.c;
});

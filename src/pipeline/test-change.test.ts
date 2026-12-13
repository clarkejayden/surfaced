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

test("a new business can test its own wording against its frozen audit after reloading the inputs", async (t) => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { makeSimulationInput, saveSimulationInput, loadSimulationInput } = await import("./simulation-input.js");
  const directory = await mkdtemp(join(tmpdir(), "owner-sim-test-"));
  const previous = process.env.CACHE_DIR;
  process.env.CACHE_DIR = directory;
  t.after(async () => {
    if (previous === undefined) delete process.env.CACHE_DIR;
    else process.env.CACHE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  });
  const target = { id: "cafe", name: "Example Cafe", aliases: [], domains: ["cafe.example"] };
  const home = { id: "cafe.own_site", business_id: target.id, kind: "own_site" as const,
    url: "https://cafe.example", markdown: "Example Cafe", fetched_at: new Date().toISOString() };
  const prompt = { id: "brunch", text: "Where can I get brunch?", intent: "food", qualifier: "",
    phrasing: "short" as const, split: "holdout" as const, fast_mode: true };
  const input = makeSimulationInput(target, [target], [prompt], home, [
    { name: "Other Cafe", position: 1, mapsUrl: "https://maps.example/other" },
  ]);
  const key = await saveSimulationInput(input);
  const newer = await saveSimulationInput(makeSimulationInput(target, [target], [prompt], { ...home, markdown: "Updated page" }, []));
  assert.notEqual(key, newer);
  const result = await testChange({ report: key, text: "Brunch on Sundays" }, async (prompts, set, opts) => {
    assert.deepEqual(prompts, [prompt]);
    const [page, rival] = set.context.brunch!.map(id => set.snapshots[id]!);
    assert.equal(rival!.markdown, "Other Cafe");
    assert.ok(page!.markdown.startsWith(home.markdown));
    const edited = page!.markdown.includes("Brunch on Sundays");
    return Array.from({ length: opts.orders }, (_, run) => ({
      prompt: prompt.id, run, engine: opts.engine, source: "simulated", snapshot_set_id: set.id,
      status: "ok", businesses_mentioned_in_order: edited ? [target.id] : [], cited_urls: [home.url],
      raw_text: "x", created_at: home.fetched_at,
    }));
  });
  assert.deepEqual(result.before, { count: 0, of: 3 });
  assert.deepEqual(result.after, { count: 3, of: 3 });
  assert.deepEqual(await loadSimulationInput(key), input);
});

test("edit lift compares only runs scored on both homepages", async () => {
  const partial: SimulateFn = async (prompts, set, opts) => {
    const rows = await fake(prompts, set, opts);
    const edited = !!set.snapshots["pastis-home~edit"];
    return rows.map(row => row.run === (edited ? 1 : 0)
      ? { ...row, status: "no_answer" as const, businesses_mentioned_in_order: [] } : row);
  };
  const result = await testChange({ report: "pastis", text: "Open until 2am" }, partial);
  assert.deepEqual(result.before, { count: 0, of: 10 });
  assert.deepEqual(result.after, { count: 5, of: 10 });
  assert.equal(result.lift_points, 50);
});

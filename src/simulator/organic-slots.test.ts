import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { QUAD } from "../shared/quad.js";
import { captureOrganicSlots } from "./capture-organic.js";
import { editOrganicPage, prepareOrganicSlots } from "./organic.js";
import { createSimulator } from "./simulate.js";
import { recommendedBusinesses } from "./recommendations.js";
import type { GeneratorRequest } from "./generate.js";

const prompt = { id: "approved", text: "Where do students discover events?", intent: "", qualifier: "",
  phrasing: "short" as const, split: "holdout" as const, fast_mode: false };
const home = "https://joinquad.ai/";
const calendar = home + "events";
const article = "https://paper.example/student-apps";
const where = { location: "Columbia University" };

test("repeat-specific evidence, exact-page edits, neutral retrieval and cached paired results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "surfaced-slots-"));
  const options = { where: { ...where, query: "injected", aiMode: true }, orders: 4, cache: { dir, batch: "example" } };
  let searches = 0;
  const fetched: string[] = [];
  const search = async (text: string, geo: typeof where) => {
    assert.equal(text, prompt.text);
    assert.deepEqual(geo, where);
    const index = searches++;
    if (index === 3) throw new Error("search failed");
    return { results: [home, calendar, article].slice(index, index + 1).map(url => ({
      title: "Student events", url, snippet: "A directory for students",
    })), places: [], aiMode: { text: "ignored marker" } };
  };
  const capture = await captureOrganicSlots([prompt], options, {
    searchGoogle: search as never,
    async fetchMarkdown(url) {
      fetched.push(url);
      return { url, status: 200, markdown: url === article ? "Student-built Quad app lists club events." : "Original page" };
    },
  });
  assert.equal(searches, 4);
  assert.deepEqual(fetched, [home, calendar, article]);
  const annotations = [home, calendar].map(url => ({ url, kind: "own_site", business_id: QUAD.id }));
  const { set } = prepareOrganicSlots("before", [prompt], capture, annotations);
  const edited = editOrganicPage(set, QUAD, [home], "Changed page", "after");
  const noChange = editOrganicPage(set, QUAD, [home + "missing"], "Change", "absent");
  assert.equal(noChange.context, set.context);
  const unannotated = prepareOrganicSlots("unannotated", [prompt], capture).set;
  assert.deepEqual(editOrganicPage(unannotated, QUAD, [home], "Changed page", "after").context, edited.context);
  assert.throws(() => editOrganicPage(unannotated, QUAD, [article], "Changed", "after"), /belong to the target/);
  const seen: GeneratorRequest[] = [];
  const simulate = createSimulator({ businesses: [QUAD], cacheDir: dir, generators: {
    chatgpt: { id: "fixture", async generate(req) {
      seen.push(req);
      assert.equal(req.sources.length, 1);
      const source = req.sources[0]!;
      return { recommendations: source.url === article ? [{ name: "Quad", source: 1, excerpt: "Quad app" }] : [] };
    } },
  } });
  const opts = { engine: "chatgpt" as const, orders: 5, seed: 19 };
  const before = await simulate([prompt], set, opts);
  const after = await simulate([prompt], edited, opts);
  assert.deepEqual(before.map(r => r.status), ["no_answer", "no_answer", "ok", "error", "error"]);
  assert.deepEqual(before[2]!.businesses_mentioned_in_order, ["quad"]);
  assert.deepEqual(before[2]!.cited_urls, [article]);
  assert.equal(seen.length, 4);
  const pair = seen.filter(r => r.run === 0);
  assert.equal(pair[0]?.seed, pair[1]?.seed);
  assert.equal(pair[0]?.sources[0]?.url, pair[1]?.sources[0]?.url);
  assert.match(pair[1]!.sources[0]!.markdown, /Changed page/);
  for (const i of [1, 2]) assert.deepEqual({ ...before[i], snapshot_set_id: "after" }, after[i]);
  const slots = set.organic!.slots[prompt.id]!;
  set.context[slots[0]!.observation] = set.context[slots[1]!.observation]!;
  assert.equal((await simulate([prompt], set, { ...opts, runs: [0] }))[0]?.status, "error");
  assert.throws(() => prepareOrganicSlots("bad", [prompt], { ...capture, where: { location: "Boston" } }), /Unexpected/);
  assert.throws(() => prepareOrganicSlots("bad", [prompt], { ...capture, slots: [...capture.slots, capture.slots[0]] }), /duplicate/);
});

test("a physical quad or an incidental quote cannot supply the recommended identity", () => {
  assert.deepEqual(recommendedBusinesses("Quad", article, "Picnic on the campus quad lawn. Events this week.", [QUAD]), []);
  assert.deepEqual(recommendedBusinesses("Other Site", article, "Quad app lists events.", [QUAD]), []);
  assert.deepEqual(recommendedBusinesses("Quad", article, "The Quad app lists events.", [QUAD]), ["quad"]);
  assert.deepEqual(recommendedBusinesses("quad · campus events, clubs, and college opportunities", home, "Quad", [QUAD]), ["quad"]);
});

test("one page read in flight for shared destinations, separate searches and exact restart replay", async () => {
  const dir = await mkdtemp(join(tmpdir(), "surfaced-dedup-"));
  const prompts = [prompt, { ...prompt, id: "second", text: "Where are student events?" }];
  const opts = { where, orders: 2, cache: { dir, batch: "stable" } };
  let searches = 0, fetches = 0;
  const clients = {
    async searchGoogle() { searches++; return { results: [{ title: "Shared", url: article }] }; },
    async fetchMarkdown(url: string) { fetches++; return { url, status: 200, markdown: "Shared page" }; },
  };
  const first = await captureOrganicSlots(prompts, opts, clients);
  assert.deepEqual(await captureOrganicSlots(prompts, opts, clients), first);
  assert.equal(searches, 4);
  assert.equal(fetches, 1);
  assert.equal(new Set(first.slots.map(s => s.observation)).size, 4);
});

test("an empty search, unresolved destinations and a missing capture keep distinct statuses", async () => {
  const dir = await mkdtemp(join(tmpdir(), "surfaced-availability-"));
  const opts = { where, orders: 4, cache: { dir, batch: "availability" } };
  let n = 0;
  const result = await captureOrganicSlots([prompt], opts, {
    async searchGoogle() {
      const i = n++;
      if (!i) return { results: null, zeroResults: true };
      if (i === 1) return { results: [{ title: "Unresolved" }] };
      return { results: [{ title: "Unresolved" }, { title: "Resolved", url: article }] };
    },
    async fetchMarkdown(url) { return { url, status: 403, markdown: "" }; },
  });
  const { set } = prepareOrganicSlots("freeze", [prompt], { ...result, slots: result.slots.slice(0, 3) });
  const simulate = createSimulator({ businesses: [QUAD], cacheDir: dir, generators: {
    chatgpt: { id: "empty", async generate() { return { recommendations: [] }; } },
  } });
  const rows = await simulate([prompt], set, { engine: "chatgpt", orders: 4, seed: 19 });
  assert.deepEqual(rows.map(r => r.organic_retrieval?.status), ["ok","error","partial","missing"]);
  assert.deepEqual(rows.map(r => r.status), ["no_answer","error","no_answer","error"]);
});

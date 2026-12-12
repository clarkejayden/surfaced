import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Prompt, SnapshotSet } from "../shared/types.js";
import { prepareOrganic } from "./organic.js";
import { createSimulator, withEditedSnapshot } from "./simulate.js";

const prompt: Prompt = {
  id: "p1", text: "classes nearby", intent: "", qualifier: "", phrasing: "short",
  split: "holdout", fast_mode: true,
};
const other = { ...prompt, id: "p2", text: "classes for groups" };
const time = "2026-12-12T08:00:00Z";
const pageTime = "2026-12-12T09:00:00Z";
const owner = { url: "https://studio.example/classes", kind: "own_site", business_id: "studio" };
const hit = (url: string, snippet = "Class details") => ({ title: "Classes", url, snippet });
const capture = (p: Prompt, results: unknown[] = [], places: unknown[] = []) =>
  ({ query: p.text, location: "Brooklyn, New York", fetched_at: time, results, places });
const sources = (set: SnapshotSet, p: Prompt) => set.context[p.id]!.map((id) => set.snapshots[id]!);

test("selects eight distinct canonical organic hits and three local cards in capture order", () => {
  const ranked = Array.from({ length: 9 }, (_, i) => hit(`https://publisher.example/${i + 1}`));
  const searches = {
    p1: {
      ...capture(prompt, [
        hit("https://request.usestring.ai/v1/search/link/wrapper"),
        hit("http://127.0.0.1/classes"),
        hit("https://maps.app.goo.gl/unresolved"),
        ranked[0], hit(`${ranked[0]!.url}#duplicate`), ...ranked.slice(1),
      ], [
        { name: "Without a destination" },
        { name: "First", url: ranked[0]!.url, address: "1 Main", category: "Art school" },
        { name: "Second", mapsUrl: "https://www.google.com/maps?cid=123", url: owner.url },
        { name: "Third", mapsUrl: "https://maps.app.goo.gl/unresolved", url: "https://third.example/" },
        { name: "Fourth", url: "https://fourth.example/" },
      ]),
      aiMode: { text: "Owner from AI answers", sources: [{ url: owner.url }] },
    },
  };
  const { set, coverage } = prepareOrganic("frozen", [prompt], searches, [owner]);
  const pages = sources(set, prompt);
  assert.deepEqual(pages.map(({ url }) => url), [
    ...ranked.slice(0, 8).map(({ url }) => url),
    ranked[0]!.url, "https://www.google.com/maps?cid=123", "https://third.example/",
  ]);
  assert.deepEqual(pages.map(({ retrieval }) => retrieval!.rank), [4, 6, 7, 8, 9, 10, 11, 12, 2, 3, 4]);
  assert.equal(pages[8]?.markdown, "Local place snippet\nFirst\n1 Main\nArt school");
  assert.ok(pages.every(({ business_id, markdown, fetched_at }) =>
    business_id === undefined && !markdown.includes("Owner from AI answers") && fetched_at === time));
  assert.equal(coverage[0]?.skippedResults, 4);
  assert.equal(coverage[0]?.skippedPlaces, 1);
  assert.deepEqual(prepareOrganic("frozen", [prompt], searches, [owner]).set, set);
});

test("page edits replace only fetched copies of the same owned page and preserve query-specific snippets", () => {
  const third = { ...prompt, id: "p3", text: "weekend classes" };
  const otherOwner = { ...owner, url: "https://studio.example/calendar" };
  const publisher = { url: "https://publisher.example/classes", kind: "publisher", business_id: owner.business_id };
  const page = (url: string, snippet: string) =>
    ({ ...hit(url, snippet), page_text: "Original text. ".repeat(300), page_fetched_at: pageTime });
  const { set } = prepareOrganic("frozen", [prompt, other, third], {
    p1: capture(prompt, [page(owner.url, "First query"), page(publisher.url, "Editorial")]),
    p2: capture(other, [page(owner.url, "Second query"), page(otherOwner.url, "Calendar")]),
    p3: capture(third, [{ ...hit(owner.url, "Snippet only"), page_fetched_at: pageTime }],
      [{ name: "Studio", url: owner.url }]),
  }, [owner, otherOwner, publisher]);
  const [original, article] = sources(set, prompt);
  const [alsoOriginal, calendar] = sources(set, other);
  const [snippet, card] = sources(set, third);
  assert.notEqual(original!.id, alsoOriginal!.id);
  assert.doesNotMatch(original!.markdown, /Second query/);
  assert.equal(original!.fetched_at, time);
  assert.equal(original!.retrieval?.channel, "organic");
  assert.ok(original!.retrieval?.channel === "organic" && original!.retrieval.page?.fetched_at === pageTime);
  assert.match(original!.markdown, /Fetched page text\nOriginal text/);
  const edit = "A new class. ".repeat(300);
  const after = withEditedSnapshot(set, original!, edit, "after");
  for (const p of [prompt, other]) {
    const [before] = sources(set, p);
    const [edited] = sources(after, p);
    assert.ok(before!.retrieval?.channel === "organic" && edited!.retrieval?.channel === "organic");
    assert.equal(edited!.retrieval.snippet, before!.retrieval.snippet);
    assert.equal(edited!.edited_from, before!.id);
    assert.equal(edited!.url, before!.url);
    assert.equal(before!.retrieval.page?.markdown.length, 2500);
    assert.equal(edited!.retrieval.page?.markdown, edit.slice(0, 2500).trimEnd());
    assert.doesNotMatch(edited!.markdown, /Original text/);
  }
  assert.equal(sources(after, prompt)[1], article);
  assert.equal(sources(after, other)[1], calendar);
  assert.deepEqual(sources(after, third), [snippet, card]);
  for (const ineligible of [article, snippet, card]) {
    assert.throws(() => withEditedSnapshot(set, ineligible!, "changed", "after"), /fetched owner page/);
  }
});

test("rejects missing captures, duplicate prompts, and invalid search metadata", () => {
  const searches = { p1: capture(prompt) };
  assert.throws(() => prepareOrganic("frozen", [prompt, other], searches), /Missing search capture.*p2/);
  assert.throws(() => prepareOrganic("frozen", [prompt, prompt], searches), /distinct prompt IDs/);
  assert.throws(() => prepareOrganic("frozen", [prompt], { p1: capture(other) }), /Query mismatch/);
  for (const update of [{ fetched_at: "yesterday" }, { results: undefined }, { places: null },
    { coordinates: { latitude: 92, longitude: 0 } }, { location: "" }]) {
    assert.throws(() => prepareOrganic("frozen", [prompt], { p1: { ...searches.p1, ...update } }), /Search capture/);
  }
  assert.throws(() => prepareOrganic("frozen", [prompt], searches, [owner, { ...owner, url: owner.url + "#a" }]),
    /distinct public URLs/);
});

test("valid zero-source search preserves missing-context coverage with no generation", async () => {
  const { set, coverage } = prepareOrganic("frozen", [prompt], { p1: capture(prompt, [hit("invalid")]) });
  assert.deepEqual(set.context.p1, []);
  assert.equal(coverage[0]?.organic, 0);
  const run = createSimulator({
    businesses: [{ id: "studio", name: "Studio", aliases: [], domains: ["studio.example"] }],
    generators: { google_ai_mode: { id: "forbidden", async generate() { assert.fail("Unexpected generation"); } } },
  });
  const [answer] = await run([prompt], set, { engine: "google_ai_mode", orders: 1, seed: 19 });
  assert.equal(answer?.status, "no_answer");
});

test("the shared simulator cites a frozen local card's canonical destination", async () => {
  const dir = await mkdtemp(join(tmpdir(), "surfaced-organic-"));
  try {
    const url = "https://www.google.com/maps?cid=123";
    const { set } = prepareOrganic("frozen", [prompt], { p1: capture(prompt, [], [
      { name: "Studio", mapsUrl: url + "#listing", address: "1 Main", category: "Art school" },
    ]) });
    const run = createSimulator({
      businesses: [{ id: "studio", name: "Studio", aliases: [], domains: ["studio.example"] }],
      cacheDir: dir,
      generators: { google_ai_mode: { id: "local-card", async generate({ sources }) {
        assert.deepEqual(sources, [{ url, markdown: "Local place snippet\nStudio\n1 Main\nArt school" }]);
        return { recommendations: [{ name: "Studio", source: 1, excerpt: "Studio" }] };
      } } },
    });
    const [answer] = await run([prompt], set, { engine: "google_ai_mode", orders: 1, seed: 19 });
    assert.equal(answer?.status, "ok");
    assert.deepEqual(answer?.cited_urls, [url]);
    assert.deepEqual(answer?.businesses_mentioned_in_order, ["studio"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("prepare-organic CLI loads relative paths and emits a consumable SnapshotSet", async () => {
  const dir = await mkdtemp(join(tmpdir(), "surfaced-organic-"));
  try {
    const files = {
      "manifest.json": { id: "fast", prompts: "prompts.json", searches: "searches.json" },
      "prompts.json": [prompt],
      "searches.json": { p1: capture(prompt, [hit(owner.url)]) },
    };
    await Promise.all(Object.entries(files).map(([name, body]) => writeFile(join(dir, name), JSON.stringify(body))));
    const output = execFileSync(process.execPath, ["--import", "tsx", "src/simulator/cli.ts",
      "prepare-organic", join(dir, "manifest.json")], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, SURFACED_STRING_MCP: "1", CACHE_ONLY: "1" },
    });
    const set = JSON.parse(output) as SnapshotSet;
    assert.equal(set.id, "fast");
    assert.equal(sources(set, prompt)[0]?.url, owner.url);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

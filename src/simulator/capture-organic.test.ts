import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureOrganic } from "./capture-organic.js";
import type { Prompt } from "../shared/types.js";
import type { StringClients } from "./prepare.js";

test("freezes ordinary results, including unavailable pages, and replays them without String", async () => {
  const previousCacheOnly = process.env.CACHE_ONLY;
  delete process.env.CACHE_ONLY;
  const dir = await mkdtemp(join(tmpdir(), "surfaced-capture-"));
  const prompt: Prompt = { id: "p", text: "cafés nearby", intent: "coffee", qualifier: "", phrasing: "short", split: "holdout", fast_mode: true };
  const where = { location: "New York" };
  let fetches = 0;
  const clients: StringClients = {
    async searchGoogle(query, location) {
      assert.equal(query, prompt.text);
      assert.deepEqual(location, where);
      return {
        results: [
          { title: "Guide", url: "https://request.usestring.ai/wrapper", snippet: "Café guide" },
          { title: "Closed", url: "https://guide.example/closed", snippet: "Archive" },
          { title: "Filtered", url: "https://guide.example/challenge", snippet: "Snippet" },
          { title: "Fourth", url: "https://guide.example/fourth" },
        ],
        places: [{ name: "City Café", mapsUrl: "https://www.google.com/maps?cid=123" }],
        aiMode: { text: "Excluded marker" },
      };
    },
    async resolveSearchLink() { return "https://guide.example/cafes?utm_source=tracker#anchor"; },
    async fetchMarkdown(url) {
      fetches++;
      if (url.endsWith("/closed")) throw new Error("offline");
      return { url, status: 200, markdown: url.endsWith("/challenge") ? "Just a moment..." : "Skip to content\n[Local cafés](https://guide.example/)" };
    },
  };
  try {
    const batch = { dir, batch: "one" };
    const capture = await captureOrganic([prompt], { where, cache: batch }, clients);
    assert.equal(fetches, 3);
    const encoded = JSON.stringify(capture);
    assert.doesNotMatch(encoded, /tracker|wrapper|Excluded marker|Just a moment/);
    assert.match(encoded, /Local cafés/);
    assert.equal(capture.p!.results[0]?.url, "https://guide.example/cafes");
    assert.equal(capture.p!.results.filter(row => "page_status" in row).length, 2);
    assert.equal(capture.p!.places.length, 1);
    const noNetwork = async (): Promise<never> => assert.fail("Unexpected network call");
    process.env.CACHE_ONLY = "1";
    const replay = await captureOrganic([prompt], { where, cache: batch },
      { searchGoogle: noNetwork, fetchMarkdown: noNetwork });
    assert.equal(JSON.stringify(replay), encoded);
  } finally {
    if (previousCacheOnly === undefined) delete process.env.CACHE_ONLY;
    else process.env.CACHE_ONLY = previousCacheOnly;
    await rm(dir, { recursive: true, force: true });
  }
});

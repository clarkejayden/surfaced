import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Prompt } from "../shared/types.js";
import { captureChatGptSlots, searchSources } from "./capture-chatgpt.js";
import { prepareOrganicSlots } from "./organic.js";

test("search sources put opened pages first, then results, deduplicated and cleaned", () => {
  const found = searchSources([
    { type: "web_search_call", status: "completed", action: { type: "search", queries: ["clubs columbia"], sources: [
      { type: "url", url: "https://a.example/x?utm_source=openai" }, { type: "url", url: "https://b.example/" }, { type: "url", url: "notaurl" },
    ] } },
    { type: "web_search_call", status: "completed", action: { type: "open_page", url: "https://b.example/" } },
    { type: "message", content: [{ annotations: [{ type: "url_citation", url: "https://c.example/p?utm_source=openai" }, { type: "url_citation", url: "https://c.example/p" }] }] },
  ]);
  assert.deepEqual(found, { queries: ["clubs columbia"], sources: ["https://b.example/", "https://a.example/x"], cited: ["https://c.example/p"] });
});

test("a ChatGPT capture prepares into an ordinary snapshot set", async () => {
  const prompts: Prompt[] = [{ id: "p1", text: "student club events at Columbia", intent: "club_events" } as Prompt];
  const where = { location: "New York, NY" };
  const searches: string[] = [];
  const capture = await captureChatGptSlots(prompts, { where, orders: 2, cache: { dir: await mkdtemp(join(tmpdir(), "cgpt-")), batch: "t" } }, {
    async search(query) {
      searches.push(query);
      return { queries: [query], sources: ["https://lionhub.example/events", "https://down.example/"] };
    },
    async fetchMarkdown(url) {
      return url.includes("down") ? { status: 503, markdown: "" } : { status: 200, markdown: "# LionHub events\nLionHub lists every club event this week." };
    },
  });
  assert.equal(searches.length, 2, "one search per run");
  assert.equal(capture.slots.every((s) => s.status === "ok"), true);
  const { set, coverage } = prepareOrganicSlots(capture.batch, prompts, capture);
  assert.equal(set.organic!.slots.p1!.length, 2);
  assert.equal(coverage.every((c) => c.status === "ok"), true);
  const pages = Object.values(set.snapshots);
  assert.equal(pages.length, 4);
  assert.ok(pages.some((p) => p.markdown.includes("LionHub lists every club event")));
  assert.ok(pages.some((p) => p.url === "https://down.example/" && !p.markdown.includes("Fetched page text")));
});

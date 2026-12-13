import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prompt } from "../shared/types.js";
import { chatGptSources, mergeRuns, sourcesFromCapture } from "./mentions-list.js";

test("runs merge to one search per question, each page at its best rank, within the depth", () => {
  const s = mergeRuns("q", [["https://a.com/1", "https://b.com/2", "https://d.com/4"], ["https://b.com/2", "https://c.com/3"]], 2);
  assert.deepEqual(s.results.map((r) => [r.url, r.position]), [["https://a.com/1", 1], ["https://b.com/2", 1], ["https://c.com/3", 2]]);
  assert.equal(s.results[0]!.title, "a.com");
});

test("a capture's ok slots become one merged search per prompt; failed slots are left out", () => {
  const prompts = [{ id: "p1", text: "clubs at Columbia" }, { id: "p2", text: "events tonight" }] as Prompt[];
  const capture = { slots: [
    { prompt: "p1", status: "ok", results: [{ url: "https://x.edu/a" }, { url: "https://y.com/b" }] },
    { prompt: "p1", status: "ok", results: [{ url: "https://y.com/b" }] },
    { prompt: "p2", status: "error" },
  ] };
  const out = sourcesFromCapture(capture, prompts);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.question, "clubs at Columbia");
  assert.deepEqual(out[0]!.results.map((r) => [r.url, r.position]), [["https://x.edu/a", 1], ["https://y.com/b", 1]]);
});

test("live ChatGPT sources ask each question once per run and count failures", async () => {
  const calls: string[] = [];
  const prompts = [{ id: "p1", text: "q-mentions-test-1" }, { id: "p2", text: "q-mentions-test-fail" }] as Prompt[];
  const search = async (q: string) => {
    calls.push(q);
    if (q.endsWith("fail")) throw new Error("no");
    return { queries: [q], sources: [`https://s.com/${calls.length}`] };
  };
  const { searches, failed } = await chatGptSources(prompts, 2, { search, concurrency: 1, cache: false });
  assert.equal(searches.length, 1);
  assert.equal(failed, 2);
  assert.equal(searches[0]!.results.length, 2);
});

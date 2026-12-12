import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { askChatGpt, NYC } from "./chatgpt.js";

const query = "Where should I get dinner?";
const text = "Try Fixture Bistro.";
const search = { type: "web_search_call", status: "completed", action: { type: "search" } };
const message = {
  type: "message",
  content: [{
    type: "output_text",
    text,
    annotations: [{
      type: "url_citation", url: "https://bistro.example/?utm_source=openai", title: "Fixture",
      start_index: 4, end_index: 18,
    }],
  }],
};
const citation = { url: "https://bistro.example/", title: "Fixture" };
const openAiUrl = "https://api.openai.com/v1/responses";

function env(t: TestContext, values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

test("Kian's audit caller requires a live search and caches it under the configured model", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "surfaced-chatgpt-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  env(t, { CACHE_DIR: directory, CACHE_ONLY: undefined, OPENAI_API_KEY: "fixture-openai", OPENAI_MODEL: undefined, STRING_CHATGPT: undefined });
  const { askEngine } = await import("./index.js");
  const { cachePut } = await import("../cache/cache.js");
  const area = { location: "New York", coordinates: { latitude: 40.7, longitude: -74 } };
  const oldKey = { v: 1, engine: "chatgpt", query, ...area, run: 0 };
  await cachePut("real", oldKey, { text: "Historical answer" });

  const models: string[] = [];
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, openAiUrl);
    assert.equal(init.method, "POST");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-openai");
    const body = JSON.parse(init.body as string);
    models.push(body.model);
    assert.deepEqual(body, {
      model: body.model,
      tools: [{ type: "web_search", external_web_access: true, user_location: { type: "approximate", ...NYC } }],
      tool_choice: "required",
      input: query,
    });
    return Response.json({ status: "completed", output: [search, message] });
  });

  const answer = await askEngine("chatgpt", query, area, 0);
  assert.equal(answer.text, text);
  assert.deepEqual(answer.citations, [{ ...citation, snippet: text }]);
  for (const [i, configured] of ["", "   "].entries()) {
    process.env.OPENAI_MODEL = configured;
    assert.deepEqual(await askEngine("chatgpt", query, area, 0), answer);
    await askEngine("chatgpt", query, area, i + 1);
  }
  process.env.OPENAI_MODEL = " gpt-6.1-terra-test ";
  const custom = await askEngine("chatgpt", query, area, 0);
  assert.deepEqual(models, ["gpt-6.1-terra", "gpt-6.1-terra", "gpt-6.1-terra", "gpt-6.1-terra-test"]);

  process.env.CACHE_ONLY = "1";
  delete process.env.OPENAI_API_KEY;
  assert.deepEqual(await askEngine("chatgpt", query, area, 0), custom);
  assert.equal(fetchMock.mock.callCount(), 4);
});

test("OpenAI audit rejects answers without a completed search or usable text", async (t) => {
  env(t, { OPENAI_API_KEY: "fixture-openai", STRING_CHATGPT: undefined });
  let body: unknown;
  t.mock.method(globalThis, "fetch", async () => Response.json(body));
  for (const call of [undefined, { ...search, status: "failed" }, { ...search, action: { type: "open_page" } }]) {
    body = { status: "completed", output: call ? [call, message] : [message] };
    await assert.rejects(askChatGpt(query), /no completed web search/);
  }
  body = { status: "incomplete", output: [search, message] };
  await assert.rejects(askChatGpt(query), /did not complete/);
  body = { status: "completed", output: [search] };
  await assert.rejects(askChatGpt(query), /no answer text/);
});

test("String remains opt-in and falls back to OpenAI on failure", async (t) => {
  env(t, { OPENAI_API_KEY: "fixture-openai", STRING_API_KEY: "fixture-string", STRING_CHATGPT: "1" });
  let stringFails = false;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url === openAiUrl) return Response.json({ status: "completed", output: [search, message] });
    assert.equal(url, "https://request.usestring.ai/v1/integrations/chatgpt/answer");
    assert.deepEqual(JSON.parse(init.body as string), { query, location: "New York, New York, US" });
    return stringFails ? new Response("", { status: 404 }) : Response.json({ text, citations: [citation] });
  });
  assert.deepEqual(await askChatGpt(query), { text, citations: [citation], via: "string" });
  assert.equal(calls.length, 1);
  stringFails = true;
  assert.deepEqual(await askChatGpt(query), { text, citations: [{ ...citation, quote: text }], via: "openai" });
  assert.equal(calls.length, 3);
  assert.equal(calls[2], openAiUrl);
});

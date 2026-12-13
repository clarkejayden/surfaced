import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fetchMarkdown, hasStringKey, stringAuth } from "./string.js";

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

function captureFetch(t: TestContext) {
  const seen: Array<Record<string, string>> = [];
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    seen.push({ ...(init?.headers as Record<string, string>) });
    return new Response("# page", { status: 200 });
  }) as typeof fetch;
  return seen;
}

test("no key and no proxy flag: String counts as unavailable", (t) => {
  env(t, { STRING_API_KEY: undefined, STRING_KEY_VIA_PROXY: undefined });
  assert.equal(hasStringKey(), false);
});

test("env key: available and sent as a bearer header", async (t) => {
  env(t, { STRING_API_KEY: "fixture-string", STRING_KEY_VIA_PROXY: undefined });
  const seen = captureFetch(t);
  assert.equal(hasStringKey(), true);
  await fetchMarkdown("https://example.com/");
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.Authorization, "Bearer fixture-string");
});

test("network secret: available, and no Authorization header so the proxy adds it", async (t) => {
  env(t, { STRING_API_KEY: undefined, STRING_KEY_VIA_PROXY: "1" });
  const seen = captureFetch(t);
  assert.equal(hasStringKey(), true);
  assert.deepEqual(stringAuth(), {});
  await fetchMarkdown("https://example.com/", { readable: true });
  assert.equal(seen[0]?.Authorization, undefined);
});

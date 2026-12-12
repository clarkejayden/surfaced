import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSimulator, seededShuffle, simulate, withEditedSnapshot } from "./simulate.js";
import type { Prompt, SnapshotSet } from "../shared/types.js";

test("seededShuffle is deterministic per seed and keeps every item", () => {
  const items = ["a", "b", "c", "d", "e"];
  assert.deepEqual(seededShuffle(items, 7), seededShuffle(items, 7));
  assert.deepEqual([...seededShuffle(items, 7)].sort(), items);
});

test("withEditedSnapshot swaps only the changed page", () => {
  const snap = (id: string) => ({ id, url: `https://${id}.com`, kind: "other" as const, fetched_at: "", markdown: id });
  const set: SnapshotSet = {
    id: "before",
    context: { p1: ["own", "rival"], p2: ["rival"] },
    snapshots: { own: snap("own"), rival: snap("rival") },
  };
  const after = withEditedSnapshot(set, set.snapshots.own!, "new text", "after");
  assert.deepEqual(after.context, { p1: ["own~edit", "rival"], p2: ["rival"] });
  assert.equal(after.snapshots["own~edit"]!.markdown, "new text");
  assert.equal(set.snapshots.own!.markdown, "own"); // original untouched
});

let cacheDir: string;
const inheritedCacheOnly = process.env.CACHE_ONLY;
before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), "surfaced-simulator-tests-"));
  delete process.env.CACHE_ONLY;
});
after(async () => {
  if (inheritedCacheOnly !== undefined) process.env.CACHE_ONLY = inheritedCacheOnly;
  await rm(cacheDir, { recursive: true, force: true });
});

const business = { id: "fixture_target", name: "Fixture Studio", aliases: [], domains: ["studio.example"] };
const prompt: Prompt = {
  id: "fixture", text: "Where can I take a ceramics class?", intent: "classes",
  qualifier: "", phrasing: "short", split: "holdout", fast_mode: true,
};
const page = {
  id: "owner", url: "https://studio.example/", kind: "own_site" as const,
  business_id: business.id, fetched_at: "", markdown: "Fixture Studio offers ceramics classes.",
};
const frozen: SnapshotSet = {
  id: "before",
  context: { fixture: ["owner", "guide", "listing"] },
  snapshots: {
    owner: page,
    guide: { ...page, id: "guide", url: "https://guide.example/", kind: "listicle", markdown: "Classes guide" },
    listing: { ...page, id: "listing", url: "https://listing.example/", kind: "yelp", markdown: "Listing" },
  },
};
const options = { engine: "google_ai_mode", orders: 3, seed: 7 } as const;
const blank = { recommendations: [] };
const version = () => `test:${randomUUID()}`;

test("registered SimulateFn pairs page positions, preserves Markdown, and emits canonical records", async () => {
  const orders: Record<string, string[]> = {};
  const gen = createSimulator({
    cacheDir,
    businesses: [business],
    generators: { google_ai_mode: {
      id: version(),
      generate: async ({ sources, run }) => {
        const index = sources.findIndex((source) => source.url === page.url);
        const markdown = sources[index]!.markdown;
        const label = markdown.includes("html") ? "after" : "before";
        orders[`${label}:${run}`] = sources.map((source) => source.url);
        if (label === "after") assert.match(markdown, /```html/);
        return { recommendations: [{ name: business.name, source: index + 1, excerpt: page.markdown }] };
      },
    } },
  });
  const edited = withEditedSnapshot(frozen, page, page.markdown + "\n```html\n<script/>\n```", "after");
  const [before, after] = await Promise.all([gen([prompt], frozen, options), gen([prompt], edited, options)]);
  assert.deepEqual(before.map((r) => r.run), [0, 1, 2]);
  assert.ok(new Set(Object.values(orders).map((urls) => urls.join(","))).size > 1);
  for (const r of [...before, ...after]) {
    assert.equal(r.status, "ok");
    assert.equal(r.source, "simulated");
    assert.equal(r.prompt, prompt.id);
    assert.deepEqual(r.businesses_mentioned_in_order, [business.id]);
    assert.deepEqual(r.cited_urls, [page.url]);
    assert.deepEqual(orders[`before:${r.run}`], orders[`after:${r.run}`]);
  }
  assert.ok(after.every((r) => r.snapshot_set_id === "after"));
});

test("empty input, broken references, and invalid or failed generations stay distinct", async () => {
  let calls = 0;
  const gen = createSimulator({
    cacheDir,
    businesses: [business],
    generators: { google_ai_mode: {
      id: version(),
      generate: async ({ run }) => {
        calls++;
        if (run === 1) throw new Error("provider unavailable");
        if (run === 2) return { recommendations: [{ name: "made_up", source: 99, excerpt: "invented" }] };
        return blank;
      },
    } },
  });
  assert.deepEqual((await gen([prompt], { ...frozen, context: {} }, options)).map((r) => r.status), ["no_answer", "no_answer", "no_answer"]);
  assert.deepEqual((await gen([prompt], { ...frozen, context: { fixture: ["missing"] } }, options)).map((r) => r.status), ["error", "error", "error"]);
  assert.equal(calls, 0);
  const rows = await gen([prompt], frozen, options);
  assert.deepEqual(rows.map((r) => r.status), ["no_answer", "error", "error"]);
  assert.ok(rows.every((r) => !r.raw_text && r.cited_urls.length === 0));
  await gen([prompt], frozen, options);
  assert.equal(calls, 5, "failed calls are retried and valid empty generations are cached");
});

test("content cache coalesces concurrent requests and CACHE_ONLY reuses records with the current set id", async () => {
  const old = process.env.CACHE_ONLY;
  delete process.env.CACHE_ONLY;
  let calls = 0;
  const config = {
    cacheDir,
    businesses: [business],
    generators: { google_ai_mode: { id: version(), generate: async () => { calls++; return blank; } } },
  };
  const oneRun = { ...options, orders: 1 };
  try {
    const a = createSimulator(config);
    const b = createSimulator(config);
    await Promise.all([a([prompt], frozen, oneRun), b([prompt], frozen, oneRun)]);
    assert.equal(calls, 1);
    process.env.CACHE_ONLY = "1";
    const [hit] = await b([prompt], { ...frozen, id: "copied" }, oneRun);
    assert.equal(hit?.status, "no_answer");
    assert.equal(hit?.snapshot_set_id, "copied");
    const edit = withEditedSnapshot(frozen, page, "Changed content", "before");
    const [miss] = await a([prompt], edit, oneRun);
    assert.equal(miss?.status, "error");
    assert.match(miss?.error ?? "", /CACHE_ONLY/);
    assert.equal(calls, 1);
  } finally {
    if (old === undefined) delete process.env.CACHE_ONLY;
    else process.env.CACHE_ONLY = old;
  }
});

test("the generator limit applies across instances and engines", async () => {
  let active = 0;
  let peak = 0;
  const generator = {
    id: version(),
    generate: async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return blank;
    },
  };
  const config = { cacheDir, businesses: [business], generators: { google_ai_mode: generator, chatgpt: generator } };
  await Promise.all([
    createSimulator(config)([prompt], frozen, options),
    createSimulator(config)([prompt], frozen, { ...options, engine: "chatgpt" }),
  ]);
  assert.equal(peak, 3);
});

test("default entry identifies missing registry configuration", async () => {
  const old = process.env.SIMULATOR_BUSINESSES_FILE;
  delete process.env.SIMULATOR_BUSINESSES_FILE;
  try {
    await assert.rejects(simulate([prompt], frozen, options), /SIMULATOR_BUSINESSES_FILE.*Business/);
    assert.equal((await simulate([prompt], { ...frozen, context: {} }, options))[0]?.status, "no_answer");
  } finally {
    if (old !== undefined) process.env.SIMULATOR_BUSINESSES_FILE = old;
  }
});

test("environment-configured entry uses the selected text model and handles provider errors", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "surfaced-model-test-"));
  const registryFile = join(directory, "businesses.json");
  await writeFile(registryFile, JSON.stringify([business]));
  const env = {
    SIMULATOR_BUSINESSES_FILE: registryFile, SIMULATOR_CACHE_DIR: directory,
    GEMINI_API_KEY: "test-value", OPENAI_API_KEY: "test-value",
    SIMULATOR_GEMINI_MODEL: "test-gemini", SIMULATOR_GPT_MODEL: "test-gpt",
    CACHE_ONLY: undefined,
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  const setEnv = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  setEnv(env);
  t.after(async () => {
    setEnv(previous);
    await rm(directory, { recursive: true, force: true });
  });

  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  let fail = false;
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    requests.push({ url: input, body });
    assert.equal(body.tools, undefined);
    if (fail) return new Response("test provider rejection", { status: 429 });
    if (input.includes("googleapis")) {
      assert.equal(new Headers(init.headers).get("x-goog-api-key"), "test-value");
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(blank) }] } }] });
    }
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer test-value");
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(blank) } }] });
  });

  const oneRun = { ...options, orders: 1 };
  assert.equal((await simulate([prompt], frozen, oneRun))[0]?.status, "no_answer");
  assert.equal((await simulate([prompt], frozen, { ...oneRun, engine: "chatgpt" }))[0]?.status, "no_answer");
  assert.match(requests[0]!.url, /models\/test-gemini:generateContent$/);
  assert.deepEqual(requests[0]!.body.generationConfig, { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 });
  assert.match(requests[1]!.url, /api\.openai\.com\/v1\/chat\/completions$/);
  assert.equal(requests[1]!.body.model, "test-gpt");
  assert.equal(requests[1]!.body.temperature, 0);

  fail = true;
  const [rejected] = await simulate([{ ...prompt, text: "Different query" }], frozen, oneRun);
  assert.equal(rejected?.status, "error");
  assert.match(rejected?.error ?? "", /HTTP 429$/);
  delete process.env.GEMINI_API_KEY;
  const [missing] = await simulate([{ ...prompt, text: "Different query" }], frozen, oneRun);
  assert.match(missing?.error ?? "", /Missing GEMINI_API_KEY/);
  assert.equal(requests.length, 3);
});

test("an untracked competitor can win without revealing the target to the model", async () => {
  const competitor = "Juniper Works";
  const excerpt = "Juniper Works offers pottery classes every Friday.";
  const page = { ...frozen.snapshots.owner!, markdown: excerpt, business_id: "untracked" };
  const set: SnapshotSet = { id: "open-field", context: { fixture: ["new"] }, snapshots: { new: page } };
  const run = createSimulator({ cacheDir, businesses: [business], generators: { chatgpt: {
    id: version(),
    generate: async (request) => {
      assert.ok(!JSON.stringify(request).includes(business.name));
      assert.deepEqual(Object.keys(request.sources[0]!).sort(), ["markdown", "url"]);
      return { recommendations: [{ name: competitor, source: 1, excerpt }] };
    },
  } } });
  const [row] = await run([prompt], set, { ...options, engine: "chatgpt", orders: 1 });
  assert.equal(row?.status, "ok");
  assert.match(row!.raw_text, /Juniper Works/);
  assert.deepEqual(row!.businesses_mentioned_in_order, []);
});

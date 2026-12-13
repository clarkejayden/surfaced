import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modelGenerator, type GeneratorRequest } from "./generate.js";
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

function setEnv(values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function configureEnv(t: TestContext, values: Record<string, string | undefined>) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  t.after(() => setEnv(previous));
  setEnv(values);
}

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

test("appended evidence keeps every original source in the same position per run", async () => {
  const requests = new Map<string, { urls: string[]; seed: number }>();
  const config = {
    cacheDir,
    businesses: [business],
    generators: { google_ai_mode: {
      id: version(),
      async generate({ sources, run, seed }: GeneratorRequest) {
        const urls = sources.map(({ url }) => url);
        requests.set(`${urls.length}:${run}`, { urls, seed });
        return blank;
      },
    } },
  };
  const supplements = ["a", "b"];
  const extended: SnapshotSet = {
    id: "extended",
    context: { fixture: [...frozen.context.fixture!, ...supplements] },
    snapshots: { ...frozen.snapshots },
  };
  for (const id of supplements) extended.snapshots[id] = { ...page, id, url: `https://${id}.example/` };
  await createSimulator(config)([prompt], frozen, options);
  await createSimulator({ ...config, appendedSourceIds: new Set(supplements) })([prompt], extended, options);
  for (let run = 0; run < options.orders; run++) {
    const { urls, seed } = requests.get(`3:${run}`)!;
    assert.deepEqual(requests.get(`5:${run}`), { seed, urls: [...urls, "https://a.example/", "https://b.example/"] });
  }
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
  configureEnv(t, {
    SIMULATOR_BUSINESSES_FILE: registryFile, SIMULATOR_CACHE_DIR: directory,
    SIMULATOR_GOOGLE_PROVIDER: "gemini",
    GEMINI_API_KEY: "test-value", OPENAI_API_KEY: "test-value",
    SIMULATOR_GEMINI_MODEL: "test-gemini", SIMULATOR_GPT_MODEL: "test-gpt",
    CACHE_ONLY: undefined,
  });
  t.after(() => rm(directory, { recursive: true, force: true }));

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
  const gptRun = { ...oneRun, engine: "chatgpt" } as const;
  const gemini = await simulate([prompt], frozen, oneRun);
  const gpt = await simulate([prompt], frozen, gptRun);
  assert.equal(gemini[0]?.status, "no_answer");
  assert.equal(gpt[0]?.status, "no_answer");
  assert.match(requests[0]!.url, /models\/test-gemini:generateContent$/);
  assert.deepEqual(requests[0]!.body.generationConfig, { temperature: 0, responseMimeType: "application/json", maxOutputTokens: 4096 });
  assert.match(requests[1]!.url, /api\.openai\.com\/v1\/chat\/completions$/);
  assert.equal(requests[1]!.body.model, "test-gpt");
  assert.equal(requests[1]!.body.temperature, 0);
  const geminiSystem = requests[0]!.body.systemInstruction as { parts: Array<{ text: string }> };
  const gptMessages = requests[1]!.body.messages as Array<{ content: string }>;
  assert.equal(modelGenerator("google_ai_mode").id, JSON.stringify(["extractive-v1", "test-gemini", geminiSystem.parts[0]!.text]));
  assert.equal(modelGenerator("chatgpt").id, JSON.stringify(["extractive-v1", "test-gpt", gptMessages[0]!.content]));

  fail = true;
  const [rejected] = await simulate([{ ...prompt, text: "Different query" }], frozen, oneRun);
  assert.equal(rejected?.status, "error");
  assert.match(rejected?.error ?? "", /HTTP 429$/);
  delete process.env.GEMINI_API_KEY;
  const [missing] = await simulate([{ ...prompt, text: "Different query" }], frozen, oneRun);
  assert.match(missing?.error ?? "", /Missing GEMINI_API_KEY/);
  delete process.env.OPENAI_API_KEY;
  process.env.CACHE_ONLY = "1";
  assert.deepEqual(await simulate([prompt], frozen, oneRun), gemini);
  delete process.env.SIMULATOR_GOOGLE_PROVIDER;
  const [isolated] = await simulate([prompt], frozen, oneRun);
  assert.match(isolated?.error ?? "", /CACHE_ONLY/);
  assert.deepEqual(await simulate([prompt], frozen, gptRun), gpt);
  assert.equal(requests.length, 3);
});

function terraResponse(content: unknown) {
  return Response.json({
    status: "completed",
    output: [{ type: "reasoning" }, { type: "message", role: "assistant", status: "completed", content }],
  });
}

test("ChatGPT defaults to tool-free Terra Responses and scores only frozen evidence", async (t) => {
  configureEnv(t, { SIMULATOR_GPT_MODEL: " ", OPENAI_MODEL: " ", OPENAI_API_KEY: "fixture-openai" });
  const directory = await mkdtemp(join(cacheDir, "terra-"));
  const run = createSimulator({ cacheDir: directory, businesses: [business] });
  const oneRun = { ...options, engine: "chatgpt", orders: 1 } as const;
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-openai");
    const body = JSON.parse(init.body as string);
    assert.deepEqual(Object.keys(body).sort(), ["input", "instructions", "max_output_tokens", "model", "store", "text"]);
    assert.equal(body.model, "gpt-6.1-terra");
    assert.equal(body.max_output_tokens, 25_000);
    assert.deepEqual(body.text, { format: { type: "json_object" } });
    assert.equal(body.store, false);
    assert.match(body.instructions, /using only the frozen sources/);
    assert.ok(body.input.startsWith("JSON input:\n"));
    const input = JSON.parse(body.input.slice("JSON input:\n".length));
    assert.deepEqual(Object.keys(input).sort(), ["query", "sources"]);
    assert.equal(input.query, prompt.text);
    assert.deepEqual(new Set(input.sources), new Set(Object.values(frozen.snapshots)
      .map(({ url, markdown }) => ({ url, markdown }))));
    const source = input.sources.findIndex((s: { url: string }) => s.url === page.url) + 1;
    return terraResponse([{ type: "output_text", text: JSON.stringify({
      recommendations: [{ name: business.name, source, excerpt: page.markdown }],
    }) }]);
  });
  const cold = await run([prompt], frozen, oneRun);
  assert.equal(cold[0]?.status, "ok");
  assert.deepEqual(cold[0]?.businesses_mentioned_in_order, [business.id]);
  assert.deepEqual(cold[0]?.cited_urls, [page.url]);
  delete process.env.OPENAI_API_KEY;
  configureEnv(t, { CACHE_ONLY: "1" });
  assert.deepEqual(await run([prompt], frozen, oneRun), cold);
  process.env.OPENAI_MODEL = " gpt-6.1-terra-2026-12-11 ";
  const [otherModel] = await run([prompt], frozen, oneRun);
  assert.match(otherModel?.error ?? "", /CACHE_ONLY/);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("ChatGPT legacy overrides keep Chat Completions parameters and their offline caches", async (t) => {
  configureEnv(t, {
    SIMULATOR_GPT_MODEL: " gpt-4.1-mini ", OPENAI_MODEL: "gpt-6.1-terra", OPENAI_API_KEY: "fixture-openai",
  });
  const run = createSimulator({ cacheDir: await mkdtemp(join(cacheDir, "legacy-")), businesses: [business] });
  const oneRun = { ...options, engine: "chatgpt", orders: 1 } as const;
  const models = ["gpt-4.1-mini", "gpt-4o-mini"];
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(init.body as string);
    assert.equal(body.model, process.env.SIMULATOR_GPT_MODEL!.trim());
    assert.deepEqual(body, {
      model: body.model, messages: body.messages, temperature: 0,
      response_format: { type: "json_object" }, max_completion_tokens: 1500,
    });
    assert.equal(modelGenerator("chatgpt").id, JSON.stringify(["extractive-v1", body.model, body.messages[0].content]));
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(blank) } }] });
  });
  const saved = [];
  for (const model of models) {
    process.env.SIMULATOR_GPT_MODEL = ` ${model} `;
    saved.push(await run([prompt], frozen, oneRun));
    assert.equal(saved.at(-1)?.[0]?.status, "no_answer");
  }
  delete process.env.OPENAI_API_KEY;
  configureEnv(t, { CACHE_ONLY: "1" });
  for (const [i, model] of models.entries()) {
    process.env.SIMULATOR_GPT_MODEL = model;
    assert.deepEqual(await run([prompt], frozen, oneRun), saved[i]);
  }
  delete process.env.SIMULATOR_GPT_MODEL;
  const [terra] = await run([prompt], frozen, oneRun);
  assert.match(terra?.error ?? "", /CACHE_ONLY/);
  assert.equal(fetchMock.mock.callCount(), 2);
});

test("Terra refusals, truncation, malformed output and timeout are errors", async (t) => {
  configureEnv(t, { SIMULATOR_GPT_MODEL: undefined, OPENAI_MODEL: " gpt-6.1-terra ", OPENAI_API_KEY: "fixture-openai" });
  const run = createSimulator({ cacheDir: await mkdtemp(join(cacheDir, "terra-errors-")), businesses: [business] });
  const oneRun = { ...options, engine: "chatgpt", orders: 1 } as const;
  let reply: () => Response;
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    init.signal?.throwIfAborted();
    return reply();
  });
  const cases = [
    [() => Response.json({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }), /truncated/],
    [() => terraResponse([{ type: "refusal" }]), /refused/],
    [() => terraResponse([{ type: "output_text", text: "{" }]), /Invalid JSON/],
    [() => new Response("fixture-openai", { status: 429 }), /HTTP 429$/],
    [() => new Response("not JSON"), /Malformed OpenAI Responses response/],
  ] as const;
  for (const [response, error] of cases) {
    reply = response;
    const [row] = await run([prompt], frozen, oneRun);
    assert.equal(row?.status, "error");
    assert.match(row?.error ?? "", error);
  }
  const timeout = t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  const [row] = await run([prompt], frozen, oneRun);
  assert.match(row?.error ?? "", /timed out/);
  assert.deepEqual(timeout.mock.calls[0]?.arguments, [120_000]);
  assert.equal(fetchMock.mock.callCount(), cases.length + 1);
});

function anthropicResponse(content: unknown, stopReason = "end_turn") {
  return Response.json({ type: "message", role: "assistant", stop_reason: stopReason, content });
}

test("Google defaults to Haiku on frozen pages and replays without credentials", async (t) => {
  const directory = await mkdtemp(join(cacheDir, "haiku-"));
  const key = "fixture-anthropic-key";
  const workspace = "fixture-workspace-id";
  configureEnv(t, {
    SIMULATOR_GOOGLE_PROVIDER: undefined, ANTHROPIC_API_KEY: key, ANTHROPIC_WORKSPACE_ID: undefined,
    GEMINI_API_KEY: undefined, CACHE_ONLY: undefined,
  });
  const run = createSimulator({ cacheDir: directory, businesses: [business] });
  const oneRun = { ...options, orders: 1 };
  const requests: Array<{ url: string; init: RequestInit }> = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    const body = JSON.parse(init.body as string);
    const input = JSON.parse(body.messages[0].content);
    const source = input.sources.findIndex(({ url }: { url: string }) => url === page.url) + 1;
    return anthropicResponse([
      { type: "thinking", thinking: "Internal analysis" },
      { type: "text", text: JSON.stringify({ recommendations: [{ name: business.name, citation: `s${source}p1` }] }) },
    ]);
  });
  const cold = await run([prompt], frozen, oneRun);
  assert.equal(cold[0]?.status, "ok");
  assert.deepEqual(cold[0]?.businesses_mentioned_in_order, [business.id]);
  assert.deepEqual(cold[0]?.cited_urls, [page.url]);
  const { url, init } = requests[0]!;
  const headers = new Headers(init.headers);
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(headers.get("x-api-key"), key);
  assert.equal(headers.get("anthropic-version"), "2026-10-21");
  assert.equal(headers.get("anthropic-workspace-id"), null);
  const body = JSON.parse(init.body as string);
  assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "output_config", "system"]);
  assert.equal(body.model, "claude-haiku-5-5");
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.output_config.format.type, "json_schema");
  assert.match(body.system, /only the supplied frozen pages/);
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, "user");
  const input = JSON.parse(body.messages[0].content);
  assert.deepEqual(input, {
    query: prompt.text,
    sources: frozen.context.fixture!.map((id) => frozen.snapshots[id]!).map(({ url, markdown }, i) => ({ url, passages: [{ id: `s${i + 1}p1`, text: markdown }] })),
  });

  process.env.ANTHROPIC_API_KEY = "fixture-rotated-key";
  process.env.ANTHROPIC_WORKSPACE_ID = ` ${workspace} `;
  assert.deepEqual(await run([prompt], frozen, oneRun), cold);
  assert.equal(requests.length, 1);
  const other = { ...prompt, text: "Where are the pottery lessons?" };
  const withWorkspace = await run([other], frozen, oneRun);
  assert.equal(withWorkspace[0]?.status, "ok");
  assert.equal(new Headers(requests[1]!.init.headers).get("anthropic-workspace-id"), workspace);
  const files = await readdir(directory);
  assert.equal(files.length, 2);
  for (const file of files) {
    assert.match(file, /^[a-f0-9]{64}\.json$/);
    const cached = await readFile(join(directory, file), "utf8");
    for (const value of [key, workspace, "fixture-rotated-key"]) assert.ok(!cached.includes(value));
  }

  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_WORKSPACE_ID;
  process.env.CACHE_ONLY = "1";
  const replay = createSimulator({ cacheDir: directory, businesses: [business] });
  assert.deepEqual(await replay([prompt], frozen, oneRun), cold);
  assert.deepEqual(await replay([other], frozen, oneRun), withWorkspace);
  const edited = withEditedSnapshot(frozen, page, "Edited but not yet cached", "after");
  const [miss] = await replay([prompt], edited, oneRun);
  assert.match(miss?.error ?? "", /CACHE_ONLY/);
  delete process.env.CACHE_ONLY;
  const [missing] = await replay([prompt], edited, oneRun);
  assert.match(missing?.error ?? "", /Missing ANTHROPIC_API_KEY/);
  assert.equal(requests.length, 2);
});

test("Haiku citations resolve to the selected frozen passage and keep fenced edits intact", async (t) => {
  configureEnv(t, { SIMULATOR_GOOGLE_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "fixture-key" });
  const fence = ["```json", "{", '  "name": "Fixture Studio"', "}", "```"].join("\n");
  const edited = withEditedSnapshot(frozen, page, [page.markdown, "", fence, "A pottery class for groups."].join("\n"), "edited");
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const message = JSON.parse(init.body as string).messages[0];
    const sources = JSON.parse(message.content).sources as Array<{ url: string; passages: Array<{ id: string; text: string }> }>;
    const owner = sources.find(s => s.url === page.url)!;
    assert.deepEqual(owner.passages.map(p => p.text), [page.markdown, fence, "A pottery class for groups."]);
    return anthropicResponse([{ type: "text", text: JSON.stringify({
      recommendations: [{ name: business.name, citation: owner.passages[2]!.id }],
    }) }]);
  });
  const run = createSimulator({ cacheDir: await mkdtemp(join(cacheDir, "passages-")), businesses: [business] });
  const [answer] = await run([prompt], edited, { ...options, orders: 1 });
  assert.equal(answer?.status, "ok");
  assert.match(answer!.raw_text!, /“A pottery class for groups\.”/);
  assert.deepEqual(answer?.cited_urls, [page.url]);
});

test("Haiku errors are sanitized and are never cached or sent to a fallback", async (t) => {
  configureEnv(t, {
    SIMULATOR_GOOGLE_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "fixture-key", ANTHROPIC_WORKSPACE_ID: undefined,
    GEMINI_API_KEY: "fixture-gemini", CACHE_ONLY: undefined,
  });
  const run = createSimulator({ cacheDir: await mkdtemp(join(cacheDir, "haiku-errors-")), businesses: [business] });
  const oneRun = { ...options, orders: 1 };
  const text = (text: string) => [{ type: "text", text }];
  const successText = text(JSON.stringify(blank));
  const cases = [
    [() => anthropicResponse(successText, "refusal"), /refused/],
    [() => anthropicResponse(successText, "max_tokens"), /truncated/],
    [() => anthropicResponse(successText, "model_context_window_exceeded"), /truncated/],
    [() => anthropicResponse([], "tool_use"), /Malformed Anthropic/],
    [() => anthropicResponse(null), /Malformed Anthropic/],
    [() => anthropicResponse([null]), /Malformed Anthropic/],
    [() => Response.json({ content: successText }), /Malformed Anthropic/],
    [() => new Response("private details"), /Malformed Anthropic/],
    [() => anthropicResponse([]), /Empty Claude Haiku/],
    [() => anthropicResponse(text(" \n")), /Empty Claude Haiku/],
    [() => anthropicResponse(text("private details")), /Invalid JSON/],
    [() => anthropicResponse(text("{}")), /Invalid simulator generator response/],
    [() => anthropicResponse(text('{"recommendations":[{"name":"Fake","source":1,"excerpt":"Fabricated"}]}')), /Invalid simulator recommendation/],
    [() => anthropicResponse(text('{"recommendations":[{"name":"Fixture Studio","citation":"s999p1"}]}')), /unknown passage/],
    [() => new Response("private details", { status: 429 }), /HTTP 429$/],
    [() => { throw new Error("private details"); }, /request failed$/],
  ] as const;
  let respond: () => Response = () => anthropicResponse(successText);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls++;
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    init.signal?.throwIfAborted();
    return respond();
  });
  for (const [response, error] of cases) {
    respond = response;
    const [row] = await run([prompt], frozen, oneRun);
    assert.equal(row?.status, "error");
    assert.match(row?.error ?? "", error);
    assert.doesNotMatch(row?.error ?? "", /private details/);
  }

  const timeout = t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  const [timedOut] = await run([prompt], frozen, oneRun);
  assert.match(timedOut?.error ?? "", /timed out/);
  assert.deepEqual(timeout.mock.calls[0]?.arguments, [180_000]);
  timeout.mock.restore();
  respond = () => anthropicResponse(successText);
  assert.equal((await run([prompt], frozen, oneRun))[0]?.status, "no_answer");
  assert.equal(calls, cases.length + 2);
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

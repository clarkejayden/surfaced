import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnswerRecord, Prompt } from "../shared/types.js";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareSnapshots, resolveStringSearchLink, type PrepareOptions, type StringClients } from "./prepare.js";
import { BrowserCaptureError, browserScope, stringBrowser, type BrowserClient } from "./browser.js";

async function inTempCache<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "snap-cache-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
const fakeBrowser = async (url: string) => ({ status: 200, markdown: `Listing ${url}`, finalUrl: url });

const prompt: Prompt = { id: "p", text: "classes nearby", intent: "", qualifier: "", phrasing: "short", split: "holdout", fast_mode: true };
const cited = "https://cited.example/";
const real: AnswerRecord = {
  prompt: "p", engine: "chatgpt", run: 0, businesses_mentioned_in_order: [], cited_urls: [cited],
  raw_text: "", status: "ok", source: "real", created_at: "",
};

test("freeze keeps explicit ownership, prioritizes real citations, and tops up via located Google results", () => inTempCache(async (dir) => {
  const requested: string[] = [];
  const prepared = await prepareSnapshots({
    id: "frozen", prompts: [prompt, { ...prompt, id: "p2" }], baseline: [real], where: { location: "New York, NY" },
    pages: [
      { url: "https://own.example", kind: "own_site", business_id: "target" },
      { url: "https://maps.example/", kind: "google_business_profile", business_id: "target" },
      { url: "https://yelp.example/", kind: "yelp", business_id: "target" },
      { url: cited, kind: "listicle" },
    ],
    maxPages: 5, cache: { dir },
  }, {
    browser: fakeBrowser,
    searchGoogle: async (query, where) => {
      assert.equal(query, prompt.text);
      assert.deepEqual(where, { location: "New York, NY" });
      return { results: [{ url: "https://own.example/#duplicate" }, { url: "https://failed.example/" },
        { url: cited }, { url: "https://organic.example/" }] };
    },
    fetchMarkdown: async (url) => {
      requested.push(url);
      return { url, status: url.includes("failed") ? 403 : 200, markdown: "Captured page" };
    },
  });
  const pages = prepared.set.context.p!.map((id) => prepared.set.snapshots[id]!);
  assert.deepEqual(pages.map(({ kind }) => kind), ["own_site", "google_business_profile", "yelp", "listicle", "other"]);
  assert.equal(pages[0]!.business_id, "target");
  assert.equal(pages[3]!.url, cited);
  assert.equal(pages[4]!.url, "https://organic.example/");
  assert.deepEqual(prepared.coverage.prompts.p?.sources.map(({ role }) => role), ["owner", "owner", "owner", "cited", "organic"]);
  assert.equal(prepared.failures.filter(({ url }) => url === "https://failed.example/").length, 2);
  assert.equal(requested.length, new Set(requested).size);
  assert.ok(!requested.some((url) => url.includes("maps.example") || url.includes("yelp.example")), "listings go through browser");
}));

const yelp = "https://www.yelp.com/biz/studio-nyc";
const gbp = "https://www.google.com/maps/place/Studio+NYC";
const base = (dir: string, extra: Partial<PrepareOptions> = {}): PrepareOptions => ({
  id: "s", prompts: [prompt, { ...prompt, id: "p2" }], baseline: [], where: { location: "New York, NY" }, maxPages: 4,
  pages: [
    { url: yelp, kind: "yelp", business_id: "t" },
    { url: gbp, kind: "google_business_profile", business_id: "t" },
    { url: "https://own.example/", kind: "own_site", business_id: "t", executeJS: true },
  ],
  cache: { dir, batch: "b1" }, ...extra,
});
function counting(overrides: Partial<StringClients> = {}) {
  const calls = { fetch: [] as Array<[string, unknown]>, search: 0, browser: [] as string[] };
  const clients: StringClients = {
    fetchMarkdown: async (url, opts) => { calls.fetch.push([url, opts]); return { url, status: 200, markdown: `Page ${url}` }; },
    searchGoogle: async () => { calls.search++; return { results: [{ url: "https://organic.example/" }] }; },
    browser: async (url) => { calls.browser.push(url); return fakeBrowser(url); },
    ...overrides,
  };
  return { calls, clients };
}
const withCacheOnly = async <T>(fn: () => Promise<T>) => {
  const old = process.env.CACHE_ONLY;
  process.env.CACHE_ONLY = "1";
  try { return await fn(); } finally {
    if (old === undefined) delete process.env.CACHE_ONLY; else process.env.CACHE_ONLY = old;
  }
};

test("routes listings to the browser, JS pages to fetch+executeJS, and reuses reads across prompts and restarts", () => inTempCache(async (dir) => {
  const first = counting();
  const a = await prepareSnapshots(base(dir), first.clients);
  assert.deepEqual(first.calls.browser.sort(), [gbp, yelp].sort());
  assert.deepEqual(first.calls.fetch.filter(([url]) => url === "https://own.example/")[0]?.[1], { executeJS: true });
  assert.equal(first.calls.search, 1, "same located query is read once across prompts with the same text");
  assert.equal(a.failures.length, 0);

  // Restart: nothing remote at all, timestamps preserved, same snapshots.
  const second = counting();
  await new Promise((r) => setTimeout(r, 15));
  const b = await prepareSnapshots(base(dir), second.clients);
  assert.deepEqual([second.calls.search, second.calls.browser.length, second.calls.fetch.length], [0, 0, 0]);
  assert.deepEqual(b.set, a.set);
  assert.equal(b.capture.remote, 0);

  // A new batch refreshes everything and stamps a new capture time.
  const third = counting();
  const c = await prepareSnapshots(base(dir, { cache: { dir, batch: "b2" } }), third.clients);
  assert.equal(third.calls.browser.length, 2);
  const id = Object.keys(c.set.snapshots)[0]!;
  assert.notEqual(c.set.snapshots[id]!.fetched_at, a.set.snapshots[id]!.fetched_at);
}));

test("location is part of the search key; failed reads are not cached and retry", () => inTempCache(async (dir) => {
  let healthy = false;
  const one = counting({
    fetchMarkdown: async (url) => ({ url, status: healthy ? 200 : 503, markdown: "ok" }),
    browser: async (url) => { if (!healthy) throw new BrowserCaptureError("blocked", "challenge"); return fakeBrowser(url); },
  });
  const opts = base(dir);
  const bad = await prepareSnapshots(opts, one.clients);
  assert.ok(bad.failures.some(({ reason }) => /Browser blocked: challenge/.test(reason)));
  assert.ok(bad.failures.some(({ reason }) => /HTTP 503/.test(reason)));
  healthy = true;
  const good = await prepareSnapshots(opts, one.clients);
  assert.equal(good.failures.length, 0, "failures were retried, not replayed");
  assert.equal(good.set.context.p!.length, 4);

  const queries: unknown[] = [];
  const geo = counting({ searchGoogle: async (_q, where) => { queries.push(where); return { results: [] }; } });
  await prepareSnapshots(base(dir, { where: { location: "Austin, TX" } }), geo.clients);
  await prepareSnapshots(base(dir, { where: { location: "austin, tx " } }), geo.clients);
  assert.equal(queries.length, 1, "location is normalized and keyed");
}));

test("CACHE_ONLY replays a saved batch with zero remote calls and reports misses", () => inTempCache(async (dir) => {
  await prepareSnapshots(base(dir), counting().clients);
  const silent = counting({
    fetchMarkdown: async () => { throw new Error("remote call"); }, searchGoogle: async () => { throw new Error("remote call"); },
    browser: async () => { throw new Error("remote call"); },
  });
  const replayed = await withCacheOnly(() => prepareSnapshots(base(dir), silent.clients));
  assert.equal(replayed.failures.length, 0);
  assert.equal(replayed.capture.remote, 0);
  assert.equal(replayed.set.context.p!.length, 4);

  const missing = await withCacheOnly(() => prepareSnapshots(base(dir, { cache: { dir, batch: "unseen" } }), silent.clients));
  assert.equal(missing.set.context.p!.length, 0);
  assert.ok(missing.capture.misses >= 4);
  assert.ok(missing.failures.every(({ reason }) => /Cache miss \(CACHE_ONLY, batch "unseen"\)/.test(reason)));
  assert.deepEqual((await readdir(dir)).filter((name) => name.endsWith(".tmp")), []);
}));

const offEngine: AnswerRecord = {
  ...real, engine: "google_ai_mode", cited_urls: ["https://other-engine.example/"],
};

test("prepare isolates the selected engine and scopes file-mode prompts to its audit", () => inTempCache(async (dir) => {
  const { clients, calls } = counting();
  const opts = base(dir, { pages: [], baseline: [real, offEngine], engine: "chatgpt", scopeToAudit: true });
  const prepared = await prepareSnapshots(opts, clients);
  assert.equal(prepared.set.id, "s-chatgpt");
  assert.deepEqual(Object.keys(prepared.set.context), ["p"]);
  assert.deepEqual(calls.fetch.map(([url]) => url), [cited, "https://organic.example/"]);
  assert.deepEqual(prepared.coverage.prompts.p?.sources.map(({ url, role }) => [url, role]), [
    [cited, "cited"], ["https://organic.example/", "organic"],
  ]);
  const other = await prepareSnapshots({ ...opts, engine: "google_ai_mode" }, clients);
  assert.equal(other.set.id, "s-google_ai_mode");
  assert.deepEqual(other.coverage.prompts.p?.sources.map(({ url }) => url), [
    "https://other-engine.example/", "https://organic.example/",
  ]);
}));

test("published listing citations use String Browser without becoming explicit owner pages", () => inTempCache(async (dir) => {
  const maps = "https://www.google.com/maps?cid=13093566344940613149";
  const { clients, calls } = counting();
  const { set, coverage } = await prepareSnapshots(base(dir, {
    prompts: [prompt], pages: [], baseline: [{ ...real, cited_urls: [maps, yelp] }], maxPages: 2,
  }), clients);
  assert.deepEqual(calls, { browser: [maps, yelp], fetch: [], search: 0 });
  assert.deepEqual(coverage.prompts.p?.sources.map(({ url, role }) => [url, role]), [[maps, "cited"], [yelp, "cited"]]);
  assert.ok(Object.values(set.snapshots).every((page) => page.business_id === undefined));
}));

test("ambiguous, missing-engine, and unmatched-prompt audits fail before any String calls", () => inTempCache(async (dir) => {
  const { clients, calls } = counting();
  await assert.rejects(prepareSnapshots(base(dir, { baseline: [real, offEngine] }), clients), /select.*engine/i);
  await assert.rejects(prepareSnapshots(base(dir, { baseline: [real], engine: "google_ai_mode" }), clients), /no real audit rows.*google_ai_mode/i);
  await assert.rejects(prepareSnapshots(base(dir, { baseline: [{ ...real, prompt: "unknown" }] }), clients), /prompt.*unknown/i);
  assert.deepEqual(calls, { fetch: [], search: 0, browser: [] });
}));

test("prepare resolves String citation and organic wrappers, and reports unresolved wrappers without capturing them", () => inTempCache(async (dir) => {
  const link = (name: string) => `https://request.usestring.ai/v1/search/link/v1.${name}.signature`;
  const auditLink = link("audit");
  const badLink = link("expired");
  const organicLink = link("organic");
  const organic = "https://organic.example/full-path";
  const { clients, calls } = counting({
    // Matches the shape of String's saved Brooklyn response. displayUrl is abbreviated.
    searchGoogle: async () => ({ results: [{ url: organicLink, displayUrl: "organic.example › full..." }],
      places: [{ url: "https://local-pack.example/" }] }),
    resolveSearchLink: async (url) => url === auditLink ? cited : url === organicLink ? organic : link("another-wrapper"),
  });
  const opts = base(dir, { prompts: [prompt], pages: [], baseline: [{ ...real, cited_urls: [badLink, auditLink] }] });
  const result = await prepareSnapshots(opts, clients);
  assert.deepEqual(calls.fetch.map(([url]) => url), [cited, organic]);
  assert.match(result.failures.find(({ url }) => url === badLink)?.reason ?? "", /unresolved.*String/i);
  assert.ok(Object.values(result.set.snapshots).every(({ url }) => !url.includes("usestring.ai")));
  const replay = await withCacheOnly(() => prepareSnapshots(opts, counting().clients));
  assert.deepEqual(replay.set, result.set);
  assert.equal(replay.capture.misses, 1, "unresolved links did not enter the cache");
}));

test("the String resolver reads Location only from a known relay redirect and never visits the destination", async () => {
  const relay = "https://request.usestring.ai/v1/search/link/v1.example.signature";
  const destination = "https://publisher.example/full-page?loc=brooklyn";
  const request: typeof fetch = async (url, options) => {
    assert.equal(url, relay);
    assert.equal(options?.method, "HEAD");
    assert.equal(options?.redirect, "manual");
    return new Response(null, { status: 302, headers: { location: destination } });
  };
  assert.equal(await resolveStringSearchLink(relay, request), destination);
  assert.equal(await resolveStringSearchLink(destination, request), undefined);
  assert.equal(await resolveStringSearchLink(relay, async () => new Response(null, {
    status: 200, headers: { location: destination },
  })), undefined);
});

test("CLI prepare reads files relative to its manifest and emits a directly consumable set", () => inTempCache(async (dir) => {
  const options = base(dir, { prompts: [prompt, { ...prompt, id: "p2" }], pages: [], baseline: [real], maxPages: 1 });
  const { clients } = counting();
  const warm = await prepareSnapshots({ ...options, prompts: [prompt] }, clients);
  const manifest = join(dir, "prepare.json");
  await Promise.all([
    writeFile(join(dir, "prompts.json"), JSON.stringify(options.prompts)),
    writeFile(join(dir, "real.json"), JSON.stringify([real, { ...offEngine, prompt: "p2" }])),
    writeFile(manifest, JSON.stringify({ ...options, prompts: "./prompts.json", baseline: "./real.json", engine: "chatgpt" })),
  ]);
  const args = ["--import", "tsx", "src/simulator/cli.ts", "prepare", manifest];
  const env = { ...process.env, CACHE_ONLY: "1", STRING_API_KEY: "" };
  const command = spawnSync(process.execPath, args, { env, encoding: "utf8" });
  assert.equal(command.status, 0, command.stderr);
  const set = JSON.parse(command.stdout);
  assert.deepEqual(set, { ...warm.set, id: "s-chatgpt", context: { p: warm.set.context.p } });
  assert.equal(JSON.parse(command.stderr).capture.remote, 0);
  await writeFile(manifest, JSON.stringify({ ...options, cache: { dir, batch: "cold" } }));
  const cold = spawnSync(process.execPath, args, { env, encoding: "utf8" });
  assert.equal(cold.status, 1);
  assert.ok(JSON.parse(cold.stderr).capture.misses > 0);
  await writeFile(manifest, JSON.stringify({ ...options, prompts: "prompts.json", baseline: "real.json", engine: "google_ai_mode" }));
  await writeFile(join(dir, "real.json"), JSON.stringify([real]));
  const missing = spawnSync(process.execPath, args, { env, encoding: "utf8" });
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, "");
  assert.match(missing.stderr, /No real audit rows for requested engine google_ai_mode/);
}));

function fakeClient(opts: { status?: number; finalUrl?: string; text?: string; redirect?: { from: string; to: string } } = {}) {
  const log: string[] = [];
  let onRequest: ((event: unknown) => Promise<void>) | undefined;
  let routes = 0;
  const page = {
    addInitScript: async () => {}, setDefaultTimeout() {},
    waitForSelector: async () => {},
    goto: async () => {
      if (opts.redirect) await onRequest?.({
        requestId: "nav", resourceType: "Document", request: { url: opts.redirect.from, method: "GET" },
        responseStatusCode: 302, responseHeaders: [{ name: "location", value: opts.redirect.to }],
      });
      const status = opts.status ?? 200;
      return { ok: () => status < 400, status: () => status };
    },
    url: () => opts.finalUrl ?? yelp, evaluate: async () => opts.text ?? "# Studio NYC\n\nOpen daily",
  };
  const context = {
    grantPermissions: async (perms: string[], o: { origin: string }) => log.push(`grant:${perms}:${o.origin}`),
    routeWebSocket: async () => { routes++; }, newPage: async () => page, on() {},
    newCDPSession: async () => ({
      send: async (m: string) => { log.push(m); },
      on: (_event: string, listener: typeof onRequest) => { onRequest = listener; },
    }),
    close: async () => log.push("context.close"),
  };
  const headers: Array<Record<string, string>> = [];
  const client: BrowserClient = {
    connectOverCDP: async (_e, o) => { headers.push(o.headers); return { newContext: async () => context, close: async () => log.push("browser.close") }; },
  };
  return { client, log, headers, routes: () => routes };
}

test("browser captures public listings, scopes location, and always closes the session", async () => {
  const f = fakeClient();
  const result = await stringBrowser({ key: "k", client: f.client })(yelp, "yelp", { geolocation: { latitude: 1, longitude: 2 } });
  assert.match(result.markdown, /Studio NYC/);
  assert.ok(f.log.includes("grant:geolocation:https://www.yelp.com"));
  assert.deepEqual(f.log.slice(-2), ["context.close", "browser.close"]);
  assert.equal(f.routes(), 1);
});

test("browser allows a Maps CID to redirect to a full listing but blocks redirects outside the listing scope", async () => {
  const cid = "https://www.google.com/maps?cid=13093566344940613149";
  const full = "https://maps.google.com/maps/place/Studio+NYC";
  const maps = fakeClient({ finalUrl: full, redirect: { from: cid, to: full } });
  const result = await stringBrowser({ key: "k", client: maps.client })(cid, "google_business_profile");
  assert.equal(result.finalUrl, full);
  assert.ok(maps.log.includes("Fetch.continueResponse"));
  const external = "https://other.example/biz/studio";
  const blocked = fakeClient({ finalUrl: external, redirect: { from: yelp, to: external } });
  await assert.rejects(stringBrowser({ key: "k", client: blocked.client })(yelp, "yelp"), /redirected/);
  assert.ok(blocked.log.includes("Fetch.failRequest"));
});

test("browser reports unsupported, blocked and challenged pages without bypassing, and still closes", async () => {
  const rejects = (promise: Promise<unknown>, code: string, text: RegExp) =>
    assert.rejects(promise, (e: unknown) => e instanceof BrowserCaptureError && e.code === code && text.test(e.message) && !/secret/.test(e.message));
  const blocked = fakeClient({ status: 403 });
  await rejects(stringBrowser({ key: "secret", client: blocked.client })(yelp, "yelp"), "blocked", /HTTP 403/);
  assert.deepEqual(blocked.log.slice(-2), ["context.close", "browser.close"]);
  await rejects(stringBrowser({ key: "secret", client: fakeClient({ finalUrl: "https://www.yelp.com/login?return=x" }).client })(yelp, "yelp"), "blocked", /login/);
  await rejects(stringBrowser({ key: "secret", client: fakeClient({ text: "Are you a robot? Verify you are human" }).client })(yelp, "yelp"), "blocked", /challenge/);
  await rejects(stringBrowser({ key: "secret", client: fakeClient().client })("https://example.com/biz/x", "yelp"), "unsupported", /not supported/);
  await rejects(stringBrowser({ key: "", client: fakeClient().client })(yelp, "yelp"), "unsupported", /STRING_API_KEY/);
  assert.equal(browserScope("http://www.yelp.com/biz/x", "yelp"), undefined);
  assert.equal(browserScope("https://maps.app.goo.gl/abc", "google_business_profile"), undefined);
  assert.ok(browserScope(gbp, "google_business_profile"));
});

test("browser sends the bearer key only in connection headers", async () => {
  const f = fakeClient();
  await stringBrowser({ key: "k1", client: f.client })(yelp, "yelp");
  assert.deepEqual(f.headers, [{ Authorization: "Bearer k1" }]);
});

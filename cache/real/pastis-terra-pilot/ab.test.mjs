import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { summarize } from "./ab-report.mjs";
import { augment, curatePlaces, hashJson, requestFor, sha256, validatePlaces } from "./places.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const promptsBytes = readFileSync(join(here, "prompts.json"));
const prompts = JSON.parse(promptsBytes);
const coordinates = { latitude: 40.7406, longitude: -74.008, radius: 16000 };
const receipt = JSON.parse(readFileSync(join(here, "places-receipt.json")));
const business = { id: "pastis", name: "Pastis", aliases: [], domains: [] };

test("places receipt binds all four queries, coordinates and the curated content hash", () => {
  const check = value => validatePlaces(value, prompts, coordinates, sha256(promptsBytes));
  check(receipt);
  for (const corrupt of [
    rows => rows.pop(),
    rows => { rows[1].prompt = rows[0].prompt; },
    rows => { rows[2].request.query += " Pastis"; },
    rows => { rows[3].request.coordinates.radius = 1000; },
    rows => { rows[0].candidates[0].url = "https://request.usestring.ai/v1/search/link/opaque"; },
  ]) {
    const altered = structuredClone(receipt);
    corrupt(altered.queries);
    altered.queries_sha256 = hashJson(altered.queries);
    assert.throws(() => check(altered));
  }
  const altered = { ...receipt, queries_sha256: "wrong" };
  assert.throws(() => check(altered), /content hash/);
  assert.throws(() => validatePlaces(receipt, prompts, coordinates, sha256(promptsBytes), Buffer.from("tampered")), /Raw places hash/);
});

test("invalid sources and duplicates cannot add evidence or displace valid rows", () => {
  const prompt = prompts[0];
  const listing = { position: 1, name: "Place", address: "1 Main St", category: "Cafe", mapsUrl: "https://www.google.com/maps?cid=12" };
  const [row] = curatePlaces([prompt], coordinates, [{
    request: requestFor(prompt.text, coordinates), captured_at: "2026-12-12T00:00:00Z",
    response: { structuredContent: { places: [
      listing,
      { ...listing, position: 2, name: "Alternate" },
      { ...listing, position: 3, mapsUrl: "https://www.google.com/maps?cid=34" },
      { ...listing, position: 4, mapsUrl: "https://www.google.com/maps/dir/?cid=12" },
      { ...listing, position: 5, name: "Another", mapsUrl: "https://www.google.com/maps?cid=56" },
    ] } },
  }]);
  assert.deepEqual([row.returned, row.usable, row.candidates.map(({ rank }) => rank)], [5, 2, [1, 5]]);
  const page = { id: "old", url: listing.mapsUrl, markdown: "frozen evidence" };
  const baseline = { id: "base", context: { [prompt.id]: [page.id] }, snapshots: { old: page } };
  const previous = structuredClone(baseline);
  const { set, appendedSourceIds } = augment(baseline, [row]);
  assert.deepEqual(baseline, previous);
  assert.deepEqual(set.context[prompt.id], ["old", ...appendedSourceIds]);
  assert.equal(appendedSourceIds.size, 1);
});

test("coverage distinguishes missing arms, errors and abstentions from measured misses", () => {
  const prompt = prompts[0];
  const audit = { prompt: prompt.id, run: 0, engine: "chatgpt", source: "real", status: "ok", businesses_mentioned_in_order: ["pastis"] };
  const baseline = { ...audit, source: "simulated", status: "no_answer", businesses_mentioned_in_order: [] };
  const places = { ...baseline, run: 1, status: "error" };
  const answers = { audit: [audit], baseline: [baseline], places: [places] };
  const { overall, acrossPrompts } = summarize([prompt], [business], answers);
  assert.deepEqual(acrossPrompts.pastis.baseline, { meanAbsoluteError: null, brier: null });
  assert.equal(acrossPrompts.pastis.promptCount, 0);
  assert.deepEqual(overall.coverage.baseline, { expected: 2, scored: 0, errors: 0, abstentions: 1, missing: 1 });
  assert.deepEqual(overall.coverage.places, { expected: 2, scored: 0, errors: 1, abstentions: 0, missing: 1 });
  assert.equal(overall.venues.pastis.places.probability, null);
  assert.equal(overall.venues.pastis.audit.probability, 1);
  assert.equal(overall.venues.pastis.absoluteErrorChange, null);
  assert.throws(() => summarize([prompt], [business], { ...answers, audit: [audit, audit] }), /duplicate/);
});

test("opposite misses cannot cancel in the equally weighted prompt scores", () => {
  const questions = prompts.slice(0, 2);
  function rows(source, flip) {
    return questions.flatMap(({ id }, i) => [0, 1].map(run => ({
      prompt: id, run, engine: "chatgpt", source, status: "ok",
      businesses_mentioned_in_order: (flip ? i === 1 : i === 0) ? ["pastis"] : [],
    })));
  }
  const answers = { audit: rows("real", false), baseline: rows("simulated", true), places: rows("simulated", false) };
  const { overall, acrossPrompts } = summarize(questions, [business], answers);
  assert.equal(overall.venues.pastis.baselineAbsoluteError, 0);
  assert.deepEqual(acrossPrompts.pastis, {
    promptCount: 2, baseline: { meanAbsoluteError: 1, brier: 1 }, places: { meanAbsoluteError: 0, brier: 0 },
  });
});

test("operator flow caps provider calls, preserves pair order and replays cache-only", t => {
  const workspace = mkdtempSync(join(tmpdir(), "surfaced-terra-ab-"));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const dir = join(workspace, "cache/raw/pastis-terra-pilot/captured-new");
  const log = join(workspace, "requests.jsonl");
  const mock = join(workspace, "mock-provider.mjs");
  mkdirSync(dir, { recursive: true });
  cpSync(here, join(workspace, "cache/real/pastis-terra-pilot"), { recursive: true });
  mkdirSync(join(workspace, "cache/exports/pastis"), { recursive: true });
  cpSync(join(root, "cache/exports/pastis/businesses.json"), join(workspace, "cache/exports/pastis/businesses.json"));
  for (const name of ["node_modules", "src"]) symlinkSync(join(root, name), join(workspace, name));
  const searches = Object.fromEntries(prompts.map(({ id, text }) => [id, {
    query: text, coordinates, fetched_at: "2026-12-12T00:00:00Z", places: [],
    results: Array.from({ length: 4 }, (_, i) => ({ url: `https://example.com/${i}`, title: `Fixture Venue ${i}` })),
  }]));
  writeFileSync(join(dir, "searches.json"), JSON.stringify(searches));
  writeFileSync(join(dir, "api-reference.json"), '"previous complete reference"');
  writeFileSync(mock, `
    import assert from "node:assert/strict";
    import { appendFileSync } from "node:fs";
    let auditCalls = 0;
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "https://gateway.example/v1/responses");
      assert.equal(options.redirect, "error");
      assert.notEqual(process.env.TEST_NETWORK, "forbidden");
      const body = JSON.parse(options.body);
      assert.equal(body.model, "gpt-6.1-terra");
      appendFileSync(process.env.TEST_REQUESTS, JSON.stringify(body) + "\\n");
      if (body.tools) {
        assert.equal(body.tools[0].user_location.city, "New York");
        if (++auditCalls === 1 && process.env.TEST_NETWORK === "fail-once") return new Response("", { status: 500 });
        return Response.json({ status: "completed", output: [
          { type: "web_search_call", status: "completed", action: { type: "search" } },
          { type: "message", content: [{ type: "output_text", text: "Pastis exact fixture audit label",
            annotations: [{ type: "url_citation", url: "https://example.com/reference" }] }] },
        ] });
      }
      assert.ok(!body.input.includes("exact fixture audit label"));
      const { sources } = JSON.parse(body.input.slice("JSON input:\\n".length));
      const pastis = sources.findIndex(source => source.markdown.includes("\\nPastis\\n"));
      const recommendation = pastis < 0 ? { name: "Fixture Venue 0", source: sources.findIndex(s => s.url.endsWith("/0")) + 1, excerpt: "Fixture Venue 0" }
        : { name: "Pastis", source: pastis + 1, excerpt: "Pastis" };
      return Response.json({ status: "completed", output: [{ type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ recommendations: [recommendation] }) }] }] });
    };
  `);
  const run = (mode, network, env = {}) => spawnSync(process.execPath, [
    "--import", "tsx", "--import", mock, "cache/real/pastis-terra-pilot/run-ab.mjs", mode, "--capture-new",
  ], {
    cwd: workspace, encoding: "utf8", env: { ...process.env, OPENAI_API_KEY: "", CACHE_ONLY: "0",
      OPENAI_BASE_URL: "https://gateway.example/v1", TEST_NETWORK: network, TEST_REQUESTS: log, ...env },
  });
  const callLog = () => readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
  assert.match(run("--live", "forbidden").stderr, /OPENAI_API_KEY/);
  assert.match(run("--live", "forbidden", { OPENAI_API_KEY: "fixture", CACHE_ONLY: "1" }).stderr, /CACHE_ONLY/);
  const live = run("--live", "fail-once", { OPENAI_API_KEY: "fixture" });
  assert.equal(live.status, 1, live.stderr);
  const partial = JSON.parse(live.stdout);
  assert.equal(partial.coverage.audit.errors, 1);
  assert.equal(partial.matched, 7);
  assert.equal(readFileSync(join(dir, "api-reference.json"), "utf8"), '"previous complete reference"');
  const calls = callLog();
  assert.equal(calls.filter(body => body.tools).length, 8);
  const generators = calls.filter(body => !body.tools).map(body => JSON.parse(body.input.slice("JSON input:\n".length)));
  assert.equal(generators.length, 16);
  for (const { text } of prompts) {
    const relevant = generators.filter(({ query }) => query === text);
    const original = relevant.filter(({ sources }) => sources.length === 4);
    const places = relevant.filter(({ sources }) => sources.length === 9);
    assert.equal(original.length, 2);
    assert.equal(places.length, 2);
    assert.notDeepEqual(original[0].sources, original[1].sources);
    assert.deepEqual(places.map(({ sources }) => sources.slice(0, 4)), original.map(({ sources }) => sources));
  }
  const replay = run("--replay", "forbidden");
  assert.equal(replay.status, 0, replay.stderr);
  assert.equal(JSON.parse(replay.stdout).coverage.audit.missing, 1);
  assert.equal(callLog().length, 24);

  const retry = run("--live", "ok", { OPENAI_API_KEY: "fixture" });
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(JSON.parse(retry.stdout).matched, 8);
  assert.equal(callLog().length, 25);
  const full = JSON.parse(readFileSync(join(dir, "ab-report.json")));
  assert.equal(full.provenance.baseline, "captured-new");
  assert.equal(full.perPrompt[prompts[2].id].venues.pastis.places.count, 2);
  assert.equal(full.perPrompt[prompts[2].id].venues.pastis.baseline.count, 0);
  assert.equal(full.perPrompt[prompts[2].id].venues.pastis.absoluteErrorChange, -1);
  assert.equal(full.perPrompt[prompts[2].id].referenceEvidenceCoverage.placesRate, 1);
});

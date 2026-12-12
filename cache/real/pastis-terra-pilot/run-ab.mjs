import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evidenceCoverage, summarize } from "./ab-report.mjs";
import { augment, hashJson, sha256, validatePlaces } from "./places.mjs";
import { recordReference, TERRA_MODEL, writePrivate } from "./record-reference.mjs";
import { findMentions } from "../../../src/scoring/match.ts";
import { canonicalOrganicUrl, prepareOrganic } from "../../../src/simulator/organic.ts";
import { createSimulator } from "../../../src/simulator/simulate.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const raw = resolve(here, "../../raw/pastis-terra-pilot");
const load = async path => JSON.parse(await readFile(resolve(here, path)));
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + "\n");

async function optional(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function loadBaseline({ path, captureNew, live, manifest, prompts, capture, receipt, prepare }) {
  if (!captureNew) {
    const kind = "exact-original";
    const file = path ?? resolve(here, manifest.baseline);
    const bytes = path ? await readFile(file) : await optional(file);
    const searches = await optional(join(raw, "searches.json"));
    if (searches) assert.equal(sha256(searches), receipt.sha256["searches.json"], "Original searches hash mismatch");
    const snapshot = bytes ?? (searches && jsonBytes(prepareOrganic(prepare.id, prompts, JSON.parse(searches)).set));
    if (!snapshot) throw new Error("Original freeze unavailable. Pass --baseline /path/to/verified/frozen.json or use --capture-new.");
    assert.equal(sha256(snapshot), receipt.sha256["frozen.json"], "Original frozen evidence hash mismatch");
    return { kind, set: JSON.parse(snapshot), bytes: snapshot, directory: raw, coverage: receipt.coverage };
  }

  const kind = "captured-new";
  const directory = join(raw, kind);
  const batch = "pastis-terra-ab-new-ordinary-v1";
  let searches = await optional(join(directory, "searches.json"));
  const capturedReceipt = await optional(join(directory, "freeze-receipt.json"));
  if (capturedReceipt) {
    const frozen = JSON.parse(capturedReceipt);
    const bytes = await readFile(join(directory, "frozen.json"));
    assert.equal(sha256(bytes), frozen.baselineSha256, "Captured-new freeze hash mismatch");
    assert.ok(searches && sha256(searches) === frozen.searchesSha256, "Captured-new searches hash mismatch");
    return { ...frozen, kind, directory, bytes, set: JSON.parse(bytes) };
  }
  if (!searches) {
    if (!live) throw new Error("Captured-new ordinary evidence unavailable. Run --live --capture-new with a signed-in String MCP.");
    const { captureOrganic } = await import("../../../src/simulator/capture-organic.ts");
    const { openStringConnection } = await import("../../../src/simulator/string-connection.ts");
    const connection = openStringConnection();
    try {
      const captured = await captureOrganic(prompts, { where: capture.where, cache: { batch, dir: join(directory, "retrieval") } }, connection.clients);
      searches = jsonBytes(captured);
      await writePrivate(directory, "searches.json", captured);
    } finally {
      connection.close();
    }
  }
  const captures = JSON.parse(searches);
  assert.deepEqual(Object.keys(captures).sort(), prompts.map(({ id }) => id).sort(), "Captured-new prompt IDs mismatch");
  for (const { id, text } of prompts) {
    assert.equal(captures[id].query, text);
    assert.deepEqual(captures[id].coordinates, capture.where.coordinates);
  }
  const { set, coverage } = prepareOrganic(batch, prompts, captures);
  verifyBaseline({ set, coverage }, prompts, capture.where.coordinates);
  const bytes = jsonBytes(set);
  const frozen = { coverage, searchesSha256: sha256(searches), baselineSha256: sha256(bytes) };
  if (live) {
    await writePrivate(directory, "frozen.json", set);
    await writePrivate(directory, "freeze-receipt.json", frozen);
  }
  return { ...frozen, kind, directory, bytes, set };
}

function verifyBaseline({ set, coverage }, prompts, coordinates) {
  assert.deepEqual(Object.keys(set.context).sort(), prompts.map(({ id }) => id).sort(), "Baseline prompt IDs mismatch");
  assert.deepEqual(coverage.map(row => row.prompt), prompts.map(({ id }) => id), "Baseline coverage prompt IDs mismatch");
  for (const [i, { id, text }] of prompts.entries()) {
    const ids = set.context[id];
    assert.ok(ids.length && ids.length === new Set(ids).size, `Missing or duplicate baseline sources for ${id}`);
    const pages = ids.map(source => {
      const page = set.snapshots[source];
      assert.ok(page?.id === source && canonicalOrganicUrl(page.url) && page.markdown.trim(), `Invalid baseline snapshot for ${id}`);
      return page;
    });
    const row = coverage[i];
    assert.equal(row.query, text);
    assert.deepEqual(row.coordinates, coordinates);
    assert.equal(row.organic + row.localCards, pages.length, `Baseline source count mismatch for ${id}`);
    assert.equal(row.localCards, pages.filter(p => p.retrieval?.channel === "local_pack").length);
    assert.equal(row.fetchedPages, pages.filter(p => p.retrieval?.channel === "organic" && p.retrieval.page).length);
  }
}

async function main([mode, option, path, ...extra]) {
  if (!["--verify", "--replay", "--live"].includes(mode) ||
      (option && option !== "--capture-new" && option !== "--baseline") ||
      (option === "--baseline") !== Boolean(path) || extra.length) {
    throw new Error("Usage: run-ab.mjs --verify|--replay|--live [--baseline /path/to/frozen.json | --capture-new]");
  }
  const live = mode === "--live";
  if (live && (process.env.CACHE_ONLY === "1" || !process.env.OPENAI_API_KEY?.trim())) {
    throw new Error("Live mode requires the project's OPENAI_API_KEY and CACHE_ONLY disabled. Use --replay for cached answers.");
  }
  process.env.CACHE_ONLY = live ? "0" : "1";

  const [manifest, capture, receipt, places, prepare] = await Promise.all(
    ["calibrate.json", "capture.json", "freeze-receipt.json", "places-receipt.json", "prepare.json"].map(load),
  );
  const [promptBytes, businessBytes, rawPlaces] = await Promise.all([
    readFile(resolve(here, manifest.prompts)), readFile(resolve(here, manifest.businesses)),
    optional(join(raw, "places-responses.json")),
  ]);
  const prompts = JSON.parse(promptBytes);
  const businesses = JSON.parse(businessBytes);
  const promptHash = sha256(promptBytes);
  const coordinates = capture.where.coordinates;
  assert.equal(promptHash, receipt.sha256["prompts.json"], "Baseline prompt hash mismatch");
  assert.equal(prompts.length, 4);
  assert.equal(new Set(prompts.map(({ id }) => id)).size, 4);
  assert.ok(prompts.every(({ split }) => split === "holdout"));
  assert.deepEqual([manifest.orders, manifest.seed, manifest.target_business_id, manifest.engines], [2, 19, "pastis", ["chatgpt"]]);
  assert.equal(businesses[0]?.id, manifest.target_business_id, "Expected Pastis first in the audit registry");
  validatePlaces(places, prompts, coordinates, promptHash, rawPlaces);

  const original = await loadBaseline({ path, captureNew: option === "--capture-new", live, manifest, prompts, capture, receipt, prepare });
  verifyBaseline(original, prompts, coordinates);
  const { set: augmented, appendedSourceIds } = augment(original.set, places.queries);
  const provenance = {
    baseline: original.kind, baselineSet: original.set.id, baselineSha256: sha256(original.bytes),
    ordinarySearchesSha256: original.searchesSha256 ?? receipt.sha256["searches.json"],
    augmentedSet: augmented.id, augmentedSha256: hashJson(augmented),
    promptsSha256: promptHash, registrySha256: sha256(businessBytes),
    placesQueriesSha256: places.queries_sha256, placesRawHashVerified: Boolean(rawPlaces),
    model: TERRA_MODEL, auditSurface: "OpenAI Responses API with completed web search and public citations",
    simulatorSurface: "Tool-free OpenAI Responses API with frozen evidence",
    orders: manifest.orders, seed: manifest.seed,
  };
  const evidence = evidenceCoverage(original.set, augmented, places.queries, businesses);
  if (mode === "--verify") {
    console.log(JSON.stringify({ provenance, evidence }, null, 2));
    return;
  }

  const { directory } = original;
  // The frozen evidence is verified before loading audit labels. The simulator receives only its own inputs.
  const reference = await recordReference({ prompts, coordinates, businesses, directory, live });
  process.env.SIMULATOR_GPT_MODEL = TERRA_MODEL;
  const simulate = createSimulator({ businesses, cacheDir: join(directory, "generations"), appendedSourceIds });
  const options = { engine: "chatgpt", orders: manifest.orders, seed: manifest.seed };
  const [baseline, placesRows] = await Promise.all([
    simulate(prompts, original.set, options), simulate(prompts, augmented, options),
  ]);
  // Use the same unmerged registry as the simulator. The stand-alone audit
  // recorder keeps its legacy Roster-based export.
  const audit = reference.rows.map(row => row.status === "ok"
    ? { ...row, businesses_mentioned_in_order: findMentions(row.raw_text, businesses) }
    : row);
  const answers = { audit, baseline, places: placesRows };
  const scores = summarize(prompts, businesses, answers, evidence);
  const name = scores.overall.matched === prompts.length * manifest.orders ? "ab-report.json" : "ab-report.partial.json";
  await writePrivate(directory, name.replace("report", "answers"), answers);
  await writePrivate(directory, name, { provenance, evidence, ...scores });
  console.log(JSON.stringify({
    report: join(directory, name), mode, sourceComparison: provenance.baseline,
    coverage: scores.overall.coverage, matched: scores.overall.matched, target: scores.overall.venues.pastis,
    targetAcrossPrompts: scores.acrossPrompts.pastis,
  }, null, 2));
  if (live && scores.overall.matched < prompts.length * manifest.orders) process.exitCode = 1;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

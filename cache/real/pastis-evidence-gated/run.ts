import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { modelGenerator } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../../src/shared/types.js";

const [mode, original] = process.argv.slice(2);
assert(original && (mode === "live" || mode === "replay"), "Usage: run.ts {live|replay} ORIGINAL_PRIVATE_DIR");
const raw = "cache/raw/pastis-evidence-gated";
const priorRaw = "cache/raw/pastis-places-paired";
const published = "cache/real/pastis-evidence-gated";
const prior = "cache/real/pastis-places-paired";
const options = { engine: "google_ai_mode", orders: 3, seed: 19 } as const;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const read = async <T>(path: string, expected?: string): Promise<T> => {
  const text = await readFile(path, "utf8");
  if (expected) assert.equal(hash(text), expected, path);
  return JSON.parse(text);
};
const save = async (name: string, value: unknown) => {
  const file = join(raw, name);
  const temp = file + "." + randomUUID();
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  await rename(temp, file);
};

interface Source {
  query: string;
  rank: number;
  url: string;
  source_sha256?: string;
  fetched_at: string;
}
const retrieval = await read<{ protocol_sha256: string; candidates: Source[] }>(join(published, "retrieval.json"));
assert.equal(retrieval.protocol_sha256, hash(await readFile(join(published, "protocol.md"), "utf8")));
const previous = await read<{
  queries: { prompt: string }[]; baseline_sha256: string; candidate_sha256: string; generator_sha256: string;
}>(join(prior, "retrieval.json"));
const all = await read<Prompt[]>("cache/real/pastis-replication/prompts.json",
  "1bb6744680c715ee5d2373db55b5cbeb9b658af97d3dd3612ec37cc88c68a316");
const prompts = previous.queries.map(({ prompt }) => all.find(({ id }) => id === prompt)!);
assert.equal(new Set(prompts.map(({ id }) => id)).size, 10);
const businesses = await read<Business[]>(join(original, "businesses.json"),
  "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0");
const baseline = await read<SnapshotSet>(join(original, "frozen.json"));
assert.equal(hash(JSON.stringify(baseline)), previous.baseline_sha256);
const listings = await read<SnapshotSet>(join(priorRaw, "candidate.json"));
assert.equal(hash(JSON.stringify(listings)), previous.candidate_sha256);
const privateSources = await read<Array<Source & { markdown: string }>>(join(raw, "paired-evidence.json"));
const accepted = retrieval.candidates.filter(row => row.source_sha256);
assert.equal(privateSources.length, accepted.length);
const gated = structuredClone(baseline);
const gatedIds = new Set<string>();
const changed = new Set<string>();
for (const [i, { query, rank, url, fetched_at, markdown }] of privateSources.entries()) {
  const receipt = accepted[i]!;
  assert.deepEqual([query, rank, url, fetched_at, hash(markdown)],
    [receipt.query, receipt.rank, receipt.url, receipt.fetched_at, receipt.source_sha256]);
  const id = `official:${query}:${i}`;
  assert(gated.context[query] && !Object.hasOwn(gated.snapshots, id));
  gated.context[query].push(id);
  gated.snapshots[id] = { id, url, kind: "own_site", fetched_at, markdown };
  gatedIds.add(id);
  changed.add(query);
}
gated.id = "pastis-evidence-gated-" + hash(JSON.stringify(gated)).slice(0, 12);

const engine = modelGenerator(options.engine);
assert.equal(hash(engine.id), previous.generator_sha256);
const journal = join(raw, "attempted");
await mkdir(journal, { recursive: true, mode: 0o700 });
const manifest = { id: gated.id, digest: hash(JSON.stringify(gated)), options, generator_sha256: hash(engine.id),
  retrieval_sha256: hash(await readFile(join(published, "retrieval.json"), "utf8")) };
if (mode === "live") {
  if (changed.size) {
    assert(process.env.ANTHROPIC_API_KEY?.trim() && !process.env.ANTHROPIC_BASE_URL?.trim(),
      "Live experiment requires the historical public Anthropic endpoint and credential");
  }
  try {
    await writeFile(join(raw, "generation-manifest.json"), JSON.stringify(manifest), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
}
assert.deepEqual(await read(join(raw, "generation-manifest.json")), manifest);

const disabled = { id: engine.id, async generate() { throw new Error("Controls must come from cache"); } };
const settings = { businesses, cacheDir: join(priorRaw, "generated"), generators: { google_ai_mode: disabled } };
const old = await read<{ baseline: AnswerRecord[]; candidate: AnswerRecord[] }>(join(priorRaw, "live.json"));
process.env.CACHE_ONLY = "1";
const rawRows = await createSimulator(settings)(prompts, baseline, options);
const listingIds = new Set(Object.keys(listings.snapshots).filter(id => !Object.hasOwn(baseline.snapshots, id)));
const bareRows = await createSimulator({ ...settings, appendedSourceIds: listingIds })(prompts, listings, options);
for (const [actual, expected] of [[rawRows, old.baseline], [bareRows, old.candidate]] as const) {
  assert.equal(actual.length, 30);
  assert.equal(expected.length, 30);
  actual.forEach((row, i) => assert.deepEqual({ ...row, created_at: expected[i]!.created_at }, expected[i]));
}

const generator = {
  id: engine.id,
  async generate(request: Parameters<typeof engine.generate>[0]) {
    assert.equal(mode, "live");
    const attempt = join(journal, hash(JSON.stringify(request)));
    try {
      await writeFile(attempt, "", { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Prior attempt did not produce a cacheable answer");
      throw error;
    }
    try {
      return await engine.generate(request);
    } catch {
      throw new Error("Haiku request failed");
    }
  },
};
const simulate = createSimulator({ businesses, cacheDir: join(raw, "generated"), appendedSourceIds: gatedIds,
  generators: { google_ai_mode: generator } });
const partial: AnswerRecord[] = [];
const liveFile = join(raw, "live.json");
const priorGated = await read<{ gated: AnswerRecord[] }>(liveFile).catch(error => {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT" || mode === "replay") throw error;
  return undefined;
});
process.env.CACHE_ONLY = mode === "live" ? "0" : "1";
for (const prompt of prompts) {
  const before = rawRows.filter(row => row.prompt === prompt.id);
  const after = changed.has(prompt.id) ? await simulate([prompt], gated, options) : before;
  for (const [i, row] of after.entries()) {
    const saved = priorGated?.gated.find(item => item.prompt === row.prompt && item.run === row.run);
    if (saved) {
      if (mode === "replay" && saved.status === "error") assert.equal(row.error, "Simulator cache miss in CACHE_ONLY mode");
      else if (saved.status !== "error") assert.deepEqual({ ...row, created_at: saved.created_at }, saved);
    }
    partial.push(saved?.status === "error" ? saved : row.status === "error" ?
      { ...row, error: "No cacheable gated answer" } : row);
    assert.equal(row.run, i);
  }
  const requests = (await readdir(journal)).length;
  assert(requests <= changed.size * options.orders && requests <= 30);
  if (mode === "live") await save("live.json", { manifest, requests, changed: [...changed], gated: partial });
  console.log(prompt.id, changed.has(prompt.id) ? "gated" : "raw cache", ...after.map(row => row.status));
}
assert.equal(partial.length, 30);
if (mode === "replay") assert.equal(priorGated?.gated.length, 30);
console.log(`Controls replayed: 60. Changed slots: ${changed.size * 3}. Recorded gated attempts: ${(await readdir(journal)).length}.${mode === "replay" ? " Replay was cache-only." : ""}`);

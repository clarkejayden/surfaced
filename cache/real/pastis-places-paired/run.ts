import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { normalize, findMentions } from "../../../src/scoring/match.js";
import { modelGenerator } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../../src/shared/types.js";

const [mode, original] = process.argv.slice(2);
assert(original && ["prepare", "historical", "live", "replay"].includes(mode ?? ""),
  "Usage: run.ts {prepare|historical|live|replay} ORIGINAL_PRIVATE_DIR");
const raw = "cache/raw/pastis-places-paired";
const published = "cache/real/pastis-places-paired";
const replication = "cache/real/pastis-replication";
const options = { engine: "google_ai_mode", orders: 3, seed: 19 } as const;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const read = async <T>(file: string, digest?: string): Promise<T> => {
  const value = await readFile(file, "utf8");
  if (digest) assert.equal(hash(value), digest, file);
  return JSON.parse(value);
};
const save = (file: string, value: unknown) =>
  writeFile(file, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });

interface Place {
  name?: string;
  category?: string;
  address?: string;
  hours?: string;
  url?: string;
  mapsUrl?: string;
}
interface Capture {
  args: { query: string; searchType: string; language: string; location: string; coordinates: unknown };
  captured_at: string;
  status: string;
  places: Place[] | null;
}

function publicUrl(value?: string) {
  if (typeof value !== "string" || !value) return;
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
        url.hostname !== "request.usestring.ai") return url.href;
  } catch {
    return;
  }
}

const field = (text?: string) => text?.replace(/\s+/g, " ").trim() ?? "";
const allPrompts = await read<Prompt[]>(join(replication, "prompts.json"),
  "1bb6744680c715ee5d2373db55b5cbeb9b658af97d3dd3612ec37cc88c68a316");
const intents = new Map<string, number>();
const prompts = allPrompts.filter(({ intent }) => {
  const count = (intents.get(intent) ?? 0) + 1;
  intents.set(intent, count);
  return count <= 2;
});
assert.equal(prompts.length, 10);
const businesses = await read<Business[]>(join(original, "businesses.json"),
  "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0");
const baseline = await read<SnapshotSet>(join(original, "frozen.json"));
assert.equal(hash(JSON.stringify(baseline)), "0a768f3fbf9146bb335527ba4230b5e4593d0c2c5b97fb6ecd1744b5ff459426");

const candidate: SnapshotSet = structuredClone(baseline);
const appendedSourceIds = new Set<string>();
const retrieval = [];
for (const prompt of prompts) {
  const captureText = await readFile(join(raw, prompt.id + ".json"), "utf8");
  const capture = JSON.parse(captureText) as Capture;
  assert.deepEqual(capture.args, {
    query: prompt.text, searchType: "places", language: "en", location: "Meatpacking District, New York, NY",
    coordinates: { latitude: 40.7406, longitude: -74.008, radius: 1000 },
  });
  const originalIds = baseline.context[prompt.id]!;
  const added: Array<{ rank: number; url: string; sha256: string }> = [];
  const seen = new Set<string>();
  for (const [offset, place] of (capture.places ?? []).slice(0, 5).entries()) {
    const name = field(place.name);
    const address = field(place.address);
    const url = publicUrl(place.url) ?? publicUrl(place.mapsUrl);
    const identity = normalize(name + "|" + address);
    if (!name || !url || seen.has(identity)) continue;
    seen.add(identity);
    const rank = offset + 1;
    const id = `places:${prompt.id}:${rank}`;
    assert(!Object.hasOwn(baseline.snapshots, id));
    const details = [field(place.category), address, field(place.hours)].filter(Boolean);
    const markdown = [name, ...details].join(" | ");
    candidate.snapshots[id] = { id, url, kind: "google_business_profile", fetched_at: capture.captured_at, markdown };
    candidate.context[prompt.id]!.push(id);
    appendedSourceIds.add(id);
    added.push({ rank, url, sha256: hash(markdown) });
  }
  const names = (set: SnapshotSet) => [...new Set(set.context[prompt.id]!.flatMap((id) =>
    findMentions(set.snapshots[id]!.markdown, businesses)))].sort();
  retrieval.push({
    prompt: prompt.id, status: capture.status, captured_at: capture.captured_at, capture_sha256: hash(captureText),
    returned: capture.places?.length ?? null, original_sources: originalIds.length,
    added, baseline_mentions: names(baseline), candidate_mentions: names(candidate),
  });
}
const frozenCandidateSha256 = hash(JSON.stringify(candidate));
candidate.id = "pastis-places-paired-" + frozenCandidateSha256.slice(0, 12);

const engine = modelGenerator(options.engine);
assert.equal(JSON.parse(engine.id)[1], "claude-haiku-5-5");
const generatorSha256 = hash(engine.id);
const protocolSha256 = hash(await readFile(join(published, "protocol.md"), "utf8"));
const generator = {
  id: engine.id,
  async generate(request: Parameters<typeof engine.generate>[0]) {
    assert(mode === "live", "Network disabled outside live mode");
    assert(requests < 60, "Claude request cap reached");
    requests++;
    return engine.generate(request);
  },
};
let requests = 0;

if (mode === "prepare") {
  await save(join(raw, "candidate.json"), candidate);
  await save(join(published, "retrieval.json"), {
    baseline_sha256: hash(JSON.stringify(baseline)), candidate_sha256: hash(JSON.stringify(candidate)),
    generator_sha256: generatorSha256, protocol_sha256: protocolSha256,
    queries: retrieval,
  });
  console.log(`Frozen ${prompts.length} queries and ${appendedSourceIds.size} additional cards`);
} else {
  process.env.CACHE_ONLY = mode === "live" ? "0" : "1";
  const settings = {
    businesses, generators: { google_ai_mode: generator },
    cacheDir: mode === "historical" ? join(original, "generated") : join(raw, "generated"),
  };
  const before = createSimulator(settings);
  if (mode === "historical") {
    const rows = await before(prompts, baseline, options);
    const historic = await read<AnswerRecord[]>(join(original, "simulated-final.json"));
    const prior = new Map(historic.map((row) => [`${row.prompt}:${row.run}`, row]));
    for (const row of rows) {
      const actual = prior.get(`${row.prompt}:${row.run}`)!;
      assert.equal(row.status, actual.status);
      assert.equal(row.raw_text, actual.raw_text);
      assert.deepEqual(row.businesses_mentioned_in_order, actual.businesses_mentioned_in_order);
    }
    console.log(`Reproduced ${rows.length} historical rows from exact request caches`);
  } else {
    const expected = await read<{ candidate_sha256: string; generator_sha256: string; protocol_sha256: string }>(
      join(published, "retrieval.json"),
    );
    assert.equal(hash(JSON.stringify(candidate)), expected.candidate_sha256);
    assert.equal(generatorSha256, expected.generator_sha256);
    assert.equal(protocolSha256, expected.protocol_sha256);
    if (mode === "live") {
      assert(process.env.ANTHROPIC_API_KEY?.trim(), "Missing Anthropic credential");
      assert(!process.env.ANTHROPIC_BASE_URL?.trim(), "Live experiment requires the historical public Anthropic endpoint");
      await writeFile(join(raw, "live.started"), new Date().toISOString(), { flag: "wx", mode: 0o600 });
    }
    const after = createSimulator({ ...settings, appendedSourceIds });
    const baselineRows: AnswerRecord[] = [];
    const candidateRows: AnswerRecord[] = [];
    for (const prompt of prompts) {
      const [base, treatment] = await Promise.all([
        before([prompt], baseline, options), after([prompt], candidate, options),
      ]);
      baselineRows.push(...base);
      candidateRows.push(...treatment);
      const rows = [...base, ...treatment];
      if (mode === "live") {
        await save(join(raw, "live.json"), { requests, baseline: baselineRows, candidate: candidateRows });
        console.log(`${prompt.id} ${rows.map((row) => row.status).join(" ")}`);
        if (rows.every((row) => /HTTP (400|401|402|403|404|429)$/.test(row.error ?? ""))) break;
      }
    }
    if (mode === "replay") {
      const first = await read<{ baseline: AnswerRecord[]; candidate: AnswerRecord[] }>(join(raw, "live.json"));
      for (const [actual, saved] of [[baselineRows, first.baseline], [candidateRows, first.candidate]] as const) {
        assert.equal(new Set(actual.map((row) => `${row.prompt}:${row.run}`)).size, 30);
        for (const [i, row] of saved.entries()) {
          const replayed = actual[i]!;
          assert.equal(replayed.prompt, row.prompt);
          assert.equal(replayed.run, row.run);
          if (row.status === "error") {
            assert.equal(replayed.error, "Simulator cache miss in CACHE_ONLY mode");
          } else {
            assert.deepEqual({ ...replayed, created_at: row.created_at }, row);
          }
        }
      }
    }
    console.log(`${mode} made ${requests} Claude generator requests`);
  }
}

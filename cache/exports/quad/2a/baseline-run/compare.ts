import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROFILES } from "../../../../../src/pipeline/profiles.js";
import { findMentions, normalize, urlBelongsTo } from "../../../../../src/scoring/match.js";
import { scoreVisibility } from "../../../../../src/scoring/score.js";
import { compareBaselines } from "../../../../../src/simulator/calibrate.js";
import { seededShuffle } from "../../../../../src/simulator/simulate.js";
import { QUAD } from "../../../../../src/shared/quad.js";
import type { AnswerRecord, Business, EngineId, SnapshotSet } from "../../../../../src/shared/types.js";

const exportDir = "cache/exports/quad";
const packet = fileURLToPath(new URL(".", import.meta.url));
const engines: EngineId[] = ["google_ai_mode", "chatgpt"];
const [mode, work, frozenRef, handoffHead] = process.argv.slice(2);
const read = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8"));
const jsonLines = <T>(file: string): T[] => readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const write = (file: string, value: unknown) => writeFileSync(join(packet, file), JSON.stringify(value, null, 2) + "\n");
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const hashFile = (file: string) => hash(readFileSync(file));
const git = (...args: string[]) => execFileSync("git", args);
const real = read<AnswerRecord[]>(join(exportDir, "real.json"));
const registry = read<Business[]>(join(exportDir, "businesses.json"));
const prompts = PROFILES.quad.prompts;
assert.deepEqual(prompts, read(join(exportDir, "prompts.json")));
assert.deepEqual(QUAD, registry.find((business) => business.id === QUAD.id));

const key = (record: Pick<AnswerRecord, "engine" | "prompt" | "run">) => JSON.stringify([record.engine, record.prompt, record.run]);
const index = <T extends Parameters<typeof key>[0]>(records: T[]) => {
  const map = new Map(records.map((row) => [key(row), row]));
  assert.equal(map.size, records.length, "Duplicate run key");
  return map;
};

// Supplemental prose-only comparison for stable destinations. Apply the identical
// names to both answer texts. Exclude generic aliases such as "clubs" or "events".
const stableAliases: Record<string, string[]> = {
  lionhub: ["Columbia LionHub"],
  wat2do: ["Wat2Do Columbia"],
  lionlink: [],
  columbia_business_school: ["Columbia Business School"],
  university_life: ["Columbia University Life", "University Life"],
  sps_engage_school_of_professional_studies: ["SPS Engage"],
  arts_initiative: ["Arts Initiative"],
  columbia_financial_investment_group_cfig: ["Columbia Financial Investment Group", "CFIG"],
  columbia_global_research_and_consulting_group: ["Columbia Global Research & Consulting", "Global Research and Consulting Group", "Columbia GRC"],
  columbia_undergraduate_consulting_club: ["CUCC"],
  miller_theatre: ["Miller Theatre"],
  wallach_art_gallery: ["Wallach Art Gallery", "The Wallach"],
};
const panel = Object.entries(stableAliases).map(([id, aliases]) => {
  const entity = registry.find((business) => business.id === id);
  assert(entity, id);
  return { ...entity, aliases, domains: [] };
});
const stable = (record: AnswerRecord) => record.status === "ok" ? findMentions(record.raw_text, panel) : [];

const project = (row: AnswerRecord) => ({
  status: row.status,
  created_at: row.created_at,
  target_named: row.businesses_mentioned_in_order.includes(QUAD.id),
  tracked_ids_in_order: row.businesses_mentioned_in_order,
  stable_text_ids_in_order: stable(row),
  target_cited: row.cited_urls.some((url) => urlBelongsTo(url, QUAD)),
  citation_count: row.cited_urls.length,
});
type Projection = ReturnType<typeof project>;
type Simulation = Projection & {
  snapshot_set_id?: string;
  cited_snapshot_ids: string[];
  explicit_quad_recommendation: boolean;
  error?: string;
};
type Joined = {
  engine: EngineId; prompt: string; run: number; intent: string; split: string;
  ordered_input_ids: string[]; real: Projection; simulated: Simulation | null;
};
const summarize = (row: AnswerRecord, set: SnapshotSet): Simulation => {
  const idsByUrl = new Map(Object.values(set.snapshots).map(({ id, url }) => [url, id]));
  const cited = row.cited_urls.map((url) => {
    const id = idsByUrl.get(url);
    assert(id, "Simulator cited a URL outside the frozen set");
    return id;
  });
  const explicit = row.raw_text.split("\n").some((line) => {
    const parsed = /^(.+?) — “.*” \[(\d+)\]$/.exec(line);
    if (!parsed || cited[Number(parsed[2]) - 1] !== "quad-home") return false;
    // Only a recommendation label anchored to the official owner source qualifies.
    const label = normalize(parsed[1]!).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    return ["quad", "quad campus events clubs and college opportunities", "quad app", "joinquad", "joinquad ai"].includes(label);
  });
  return {
    ...project(row), snapshot_set_id: row.snapshot_set_id, cited_snapshot_ids: cited,
    explicit_quad_recommendation: explicit, ...(row.error ? { error: row.error } : {}),
  };
};
const restore = (row: Joined, side: "real" | "simulated", stablePanel = false): AnswerRecord | null => {
  const value = row[side];
  if (!value) return null;
  return {
    engine: row.engine, prompt: row.prompt, run: row.run, source: side,
    status: value.status, created_at: value.created_at, raw_text: "",
    businesses_mentioned_in_order: stablePanel ? value.stable_text_ids_in_order : value.tracked_ids_in_order,
    cited_urls: value.target_cited ? ["https://joinquad.ai"] : [],
  };
};
function stats(rows: Joined[]) {
  const realRecords = rows.map((row) => restore(row, "real")!);
  const predictions = rows.flatMap((row) => restore(row, "simulated") ?? []);
  const shared = (records: AnswerRecord[]) => {
    const { mention, citation, rows } = scoreVisibility(records, QUAD);
    return { mention, citation, ...rows };
  };
  const byCell = compareBaselines(realRecords, predictions, QUAD.id);
  const both = rows.filter((row) => row.real.status === "ok" && row.simulated?.status === "ok");
  const competitorComparison = panel.map(({ id, name }) => {
    const named = (side: "real" | "simulated") => both.filter((row) => row[side]?.stable_text_ids_in_order.includes(id)).length;
    return { id, name, real_mentions: named("real"), simulated_mentions: named("simulated"), both_scorable: both.length };
  });
  return {
    planned: rows.length,
    real: shared(realRecords),
    simulated: { ...shared(predictions), unattempted: rows.length - predictions.length },
    explicit_quad_recommendations: rows.filter((row) => row.simulated?.explicit_quad_recommendation).length,
    explicit_quad_missed_by_matcher: rows.filter((row) => row.simulated?.explicit_quad_recommendation && !row.simulated.target_named).length,
    matched_prompt_engine_coverage: byCell.coverage,
    matched_scorable_slots: {
      count: both.length,
      real_target_mentions: both.filter((row) => row.real.target_named).length,
      simulated_target_mentions: both.filter((row) => row.simulated?.target_named).length,
    },
    stable_prose_panel_on_matched_scorable_slots: competitorComparison,
  };
}
function aggregate(joined: Joined[]) {
  const bySplit = (rows: Joined[]) => Object.fromEntries(["tuning", "holdout"].map((split) =>
    [split, stats(rows.filter((row) => row.split === split))]));
  const byIntent = (rows: Joined[]) => Object.fromEntries([...new Set(prompts.map(({ intent }) => intent))].map((intent) =>
    [intent, stats(rows.filter((row) => row.intent === intent))]));
  return {
    overall: stats(joined),
    by_split: bySplit(joined),
    by_intent: byIntent(joined),
    by_engine: Object.fromEntries(engines.map((engine) => {
      const rows = joined.filter((row) => row.engine === engine);
      return [engine, {
        ...stats(rows),
        by_split: bySplit(rows),
        by_intent: byIntent(rows),
      }];
    })),
    by_prompt_engine: engines.flatMap((engine) => prompts.map(({ id, intent, split }) => {
      const rows = joined.filter((row) => row.engine === engine && row.prompt === id);
      const { real, simulated, matched_scorable_slots } = stats(rows);
      return {
        engine, prompt: id, intent, split, real, simulated, matched_scorable_slots,
        distinct_source_orders: new Set(rows.map(({ ordered_input_ids }) => JSON.stringify(ordered_input_ids))).size,
      };
    })),
    stable_panel: panel.map(({ id, name, aliases }) => ({ id, name, aliases })),
  };
}
const observed = index(real);
assert.equal(observed.size, 300);
assert(real.every((row) => row.source === "real" && row.status === "ok" && !row.businesses_mentioned_in_order.includes("quad")));
type RawAudit = {
  engine: EngineId; prompt_id: string; run: number; query: string;
  answer_text: string; status: string; fetched_at: string;
};
const raw = index(read<RawAudit[]>(join(exportDir, "raw.json")).map((row) => ({ ...row, prompt: row.prompt_id })));
assert.equal(raw.size, observed.size);
for (const row of real) {
  const saved = raw.get(key(row));
  assert.equal(saved?.query, prompts.find(({ id }) => id === row.prompt)?.text);
  assert.equal(saved?.answer_text, row.raw_text);
  assert.equal(saved?.status, row.status);
  assert.equal(saved?.fetched_at, row.created_at);
}
if (mode === "verify") {
  const joined = read<Joined[]>(join(packet, "matched-runs.json"));
  assert.equal(index(joined).size, observed.size);
  for (const row of joined) {
    assert.deepEqual(project(observed.get(key(row))!), row.real);
    const prompt = prompts.find(({ id }) => id === row.prompt);
    assert.equal(row.intent, prompt?.intent);
    assert.equal(row.split, prompt?.split);
    assert.equal(row.simulated?.target_named ?? false, row.simulated?.tracked_ids_in_order.includes(QUAD.id) ?? false);
    assert(row.simulated?.cited_snapshot_ids.every((id) => row.ordered_input_ids.includes(id)) ?? true);
  }
  assert.deepEqual(aggregate(joined), read(join(packet, "summary.json")));
  const manifest = read<{ hashes: Record<string, string> }>(join(packet, "manifest.json"));
  for (const [relative, expected] of Object.entries(manifest.hashes)) {
    const path = relative.startsWith("packet/") ? join(packet, relative.slice(7)) : relative;
    assert.equal(hashFile(path), expected, relative);
  }
  console.log("Verified 300 unique audit joins, published counts and file hashes.");
} else {
  assert(mode === "collect" && work && frozenRef && handoffHead);
  const refs: string[] = [frozenRef, handoffHead];
  type Event = { type: string; http?: number; code?: string; usage?: Record<string, number>; reported_model?: string;
    error?: string; blocked?: string | null; frozen_sha256?: string; generator_sha256?: string; seed?: number };
  const eventReport: Record<string, unknown> = {};
  const joined: Joined[] = [];
  for (const engine of engines) {
    const input = join(work, "input", `frozen-${engine}.json`);
    const path = `${exportDir}/2a/frozen-${engine}.json`;
    for (const ref of refs) {
      assert.equal(hash(git("show", `${ref}:${path}`)), hashFile(input), ref + " " + path);
    }
    const set = read<SnapshotSet>(input);
    const events: Event[] = jsonLines<Event>(join(work, `${engine}.live.events.jsonl`));
    assert.equal(events[0]?.frozen_sha256, hashFile(input));
    assert.equal(events[0]?.seed, 19);
    assert.equal(events.at(-1)?.type, "finish");
    const logged: AnswerRecord[] = jsonLines<AnswerRecord>(join(work, `${engine}.live.rows.jsonl`));
    // A provider-accepted but invalid preflight answer can be followed by the
    // official slot. The last checkpoint is the final result for that run key.
    const simulated = new Map<string, AnswerRecord>(logged.map((row) => [key(row), row]));
    assert([...simulated.values()].every((row) => row.engine === engine && row.source === "simulated" && observed.has(key(row))));
    const replay: Map<string, AnswerRecord> = index(jsonLines<AnswerRecord>(join(work, `${engine}.offline.rows.jsonl`)));
    assert.equal(replay.size, 150);
    let replayed = 0;
    const usage: Record<string, number> = {};
    const attempts = events.filter((event) => event.type === "attempt");
    for (const event of attempts) {
      for (const [name, count] of Object.entries(event.usage ?? {})) usage[name] = (usage[name] ?? 0) + count;
    }
    for (const prompt of prompts) {
      for (let run = 0; run < 3; run++) {
        const slot = { engine, prompt: prompt.id, run };
        const realRow = observed.get(key(slot))!;
        const sim = simulated.get(key(slot));
        const replayRow = replay.get(key(slot))!;
        if (sim && sim.status !== "error") {
          assert.deepEqual(replayRow, sim);
          replayed++;
        } else {
          assert.equal(replayRow.error, "Simulator cache miss in CACHE_ONLY mode");
        }
        const seed = parseInt(hash(JSON.stringify([19, prompt.id, run])).slice(0, 8), 16);
        joined.push({
          ...slot, split: prompt.split, intent: prompt.intent,
          ordered_input_ids: seededShuffle(set.context[prompt.id]!, seed),
          real: project(realRow), simulated: sim ? summarize(sim, set) : null,
        });
      }
    }
    eventReport[engine] = {
      frozen_sha256: events[0]?.frozen_sha256,
      generator_sha256: events[0]?.generator_sha256,
      reported_models: [...new Set(attempts.flatMap((event) => event.reported_model ?? []))],
      provider_attempts: attempts.length,
      http_200: attempts.filter((event) => event.http === 200).length,
      attempts_with_usage: attempts.filter((event) => event.usage).length,
      usage,
      replayed_cache_rows: replayed,
      permanent_block: events.at(-1)?.blocked,
      response_failures: Object.fromEntries([...new Set(attempts.flatMap((event) => event.error ?? []))]
        .map((message) => [message, attempts.filter((event) => event.error === message).length])),
    };
    const sample: AnswerRecord[] = jsonLines<AnswerRecord>(join(work, `${engine}.sample.rows.jsonl`));
    assert.equal(sample.length, 3);
    assert(sample.every((row) => row.prompt === prompts[0]?.id && row.status !== "error"));
    for (const row of sample) assert.deepEqual(row, simulated.get(key(row)));
  }
  assert.equal(index(joined).size, 300);
  write("matched-runs.json", joined);
  write("summary.json", aggregate(joined));
  const files = ["businesses.json", "real.json", "raw.json", "prompts.json"].map((file) => join(exportDir, file));
  files.push("cache/snapshots/b91baa69e16f2207bde56af595e59253.json", "src/simulator/simulate.ts", "src/simulator/generate.ts",
    "src/simulator/results-cache.ts", "src/scoring/match.ts", "src/scoring/score.ts");
  write("manifest.json", {
    production_commit: "2d4d7f0a209ff433f455ec32e3375bf01edcaa36",
    audit_commit: "4c3c6515a39fdd93916567fdea2c23fa763538ec",
    frozen_handoff_commit: frozenRef, verified_handoff_head: handoffHead,
    seed: 19, orders: 3, simultaneous_per_engine: 3,
    audit_lanes: {
      google_ai_mode: { transport: "String Google AI Mode", model: null },
      chatgpt: { transport: "OpenAI Responses with required web search", model: "gpt-6.1-terra" },
    },
    branch_neutral_cache_sample: { prompt: prompts[0]?.id, orders_per_engine: 3, matched_exactly: true },
    input_token_guard_per_engine: 1_500_000, output_token_guard_per_engine: 600_000,
    upstream_input_hashes: Object.fromEntries(["captures.json", "build-frozen.mjs", "provenance.json",
      "frozen-chatgpt.json", "frozen-google_ai_mode.json"].map((name) => [name, hashFile(join(work, "input", name))])),
    engines: eventReport,
    hashes: {
      ...Object.fromEntries(files.map((file) => [file, hashFile(file)])),
      ...Object.fromEntries(["generate.ts", "compare.ts", "matched-runs.json", "summary.json"]
        .map((file) => [`packet/${file}`, hashFile(join(packet, file))])),
    },
  });
}

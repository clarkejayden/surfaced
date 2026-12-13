/**
 * How much real AI answers change on their own, with nothing edited. Works on
 * any business's audit export (prompts.json, businesses.json, raw.json).
 *
 *   npx tsx src/eval/real-variance.ts <export-dir>                    # analysis only, no calls
 *   STRING_API_KEY=... npx tsx src/eval/real-variance.ts <export-dir> collect
 *
 * The audit's own repeat runs give the same-day spread for each engine in it.
 * `collect` asks Google AI Mode every question again, as many runs as the audit
 * had, from the audit's spot, and saves them as <export-dir>/variance/raw-<today>.json;
 * that adds the spread a day (or more) apart. Every answer is scored with one roster
 * built from businesses.json, so both days count names the same way.
 *
 * Writes <export-dir>/variance/summary.json:
 * - how alike two answers to the same question are (same day, and a day apart);
 * - for each business, how many of the 50 questions name it in each run;
 * - the noise floor for a 10-question check like the live one: how far a business's
 *   "named in k of 10" moves between two runs with nothing changed;
 * - how often the cited sites repeat.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AreaSpec } from "../engines/index.js";
import { collectAnswers, toRecord, type AuditAnswer } from "../pipeline/audit.js";
import { domainOf, Roster } from "../pipeline/roster.js";
import type { Business, EngineId, Prompt } from "../shared/types.js";

const CHECK_SIZE = 10;
const SUBSETS = 2000;
/** A business is "regular" when named for at least this share of the questions per run: 5 of 50. */
const REGULAR = 0.1;

export interface RawAnswer {
  prompt_id: string;
  engine: EngineId;
  query: string;
  run: number;
  status: string;
  fetched_at?: string;
  answer_text?: string;
  citations?: Array<{ url: string; title?: string; snippet?: string }>;
  place_cards?: Array<{ name: string; url?: string; address?: string }>;
  error?: string;
}

/** One scored answer: who it names and which sites it cites. */
export interface Scored {
  day: string;
  engine: EngineId;
  prompt: string;
  run: number;
  ok: boolean;
  named: string[];
  sites: string[];
}

export function toAuditAnswer(r: RawAnswer): AuditAnswer {
  if (r.status === "error") return { ok: false, prompt_id: r.prompt_id, engine: r.engine, query: r.query, run: r.run, error: r.error ?? "error" };
  return {
    ok: true,
    prompt_id: r.prompt_id,
    engine: r.engine,
    query: r.query,
    run: r.run,
    text: r.answer_text ?? "",
    citations: r.citations ?? [],
    places: r.place_cards ?? [],
    fetched_at: r.fetched_at ?? "",
  };
}

export function score(raw: RawAnswer[], day: string, roster: Roster): Scored[] {
  return raw.map((r) => {
    const rec = toRecord(toAuditAnswer(r), roster);
    const sites = [...new Set((r.citations ?? []).map((c) => domainOf(c.url)).filter((d): d is string => !!d))];
    return { day, engine: r.engine, prompt: r.prompt_id, run: r.run, ok: rec.status === "ok", named: rec.businesses_mentioned_in_order, sites };
  });
}

const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b);
  const union = new Set([...A, ...B]).size;
  return union ? [...A].filter((x) => B.has(x)).length / union : 1;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Every pair of answers to the same question, either from the same day or a day apart. */
export function pairs(rows: Scored[], across: boolean): Array<[Scored, Scored]> {
  const out: Array<[Scored, Scored]> = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]!, b = rows[j]!;
      if (a.prompt !== b.prompt || a.engine !== b.engine || !a.ok || !b.ok) continue;
      if ((a.day !== b.day) === across) out.push([a, b]);
    }
  }
  return out;
}

/**
 * How alike two answers to one question are. `same_names`: names in common over
 * names in either. `named_again`: of the businesses one answer names, the share
 * the other names too (both directions). `sites_again`: the same for cited sites.
 */
export function similarity(ps: Array<[Scored, Scored]>) {
  const again = (from: string[], to: string[]) => from.map((x) => (to.includes(x) ? 1 : 0));
  const names: number[] = [], sites: number[] = [];
  for (const [a, b] of ps) {
    names.push(...again(a.named, b.named), ...again(b.named, a.named));
    sites.push(...again(a.sites, b.sites), ...again(b.sites, a.sites));
  }
  return {
    pairs: ps.length,
    same_names: round(mean(ps.map(([a, b]) => jaccard(a.named, b.named)))),
    named_again: round(mean(names)),
    sites_again: round(mean(sites)),
    identical_name_lists: ps.filter(([a, b]) => jaccard(a.named, b.named) === 1).length,
  };
}

/** Seeded PRNG so the subset sampling is reproducible. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The noise floor of a k-question check for one business: pick k questions,
 * take two runs (same day or a day apart), and count how far "named in x of k"
 * moves between them with nothing changed. Returns the share of draws that
 * moved by at least 1, 2 and 3, and the 95th percentile move.
 */
export function checkNoise(rows: Scored[], business: string, runPairs: Array<[string, string]>, prompts: string[], k = CHECK_SIZE, draws = SUBSETS, seed = 19) {
  const named = new Map(rows.map((r) => [`${r.day}|${r.run}|${r.prompt}`, r.ok ? r.named.includes(business) : undefined]));
  const rand = rng(seed);
  const moves: number[] = [];
  for (let d = 0; d < draws; d++) {
    const qs = [...prompts];
    for (let i = qs.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [qs[i], qs[j]] = [qs[j]!, qs[i]!];
    }
    const pick = qs.slice(0, k);
    for (const [a, b] of runPairs) {
      let diff = 0, usable = true;
      for (const q of pick) {
        const x = named.get(`${a}|${q}`), y = named.get(`${b}|${q}`);
        if (x === undefined || y === undefined) { usable = false; break; }
        diff += Number(x) - Number(y);
      }
      if (usable) moves.push(Math.abs(diff));
    }
  }
  moves.sort((x, y) => x - y);
  const atLeast = (n: number) => round(moves.filter((m) => m >= n).length / moves.length);
  return { draws: moves.length, moved_1: atLeast(1), moved_2: atLeast(2), moved_3: atLeast(3), p95: moves[Math.floor(0.95 * (moves.length - 1))] ?? 0 };
}

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

async function collect(OUT: string, DAY2: string, prompts: Prompt[], raw1: RawAnswer[], targetId: string) {
  const first = raw1[0] as RawAnswer & { area: string; location: string; coordinates: AreaSpec["coordinates"] };
  const area: AreaSpec = { location: first.location, coordinates: first.coordinates };
  const answers = await collectAnswers({
    prompts,
    engines: ["google_ai_mode"],
    runs: new Set(raw1.filter((r) => r.engine === "google_ai_mode").map((r) => r.run)).size || 3,
    area,
    concurrency: 4,
    asOf: DAY2,
    onAnswer: (a, done, total) => {
      if (!a.ok) console.warn(`  error ${a.prompt_id} run ${a.run}: ${a.error}`);
      if (done % 25 === 0 || done === total) console.log(`  ${done}/${total}`);
    },
  });
  const raw = answers.map((a) => ({
    target_id: targetId,
    area: first.area,
    location: area.location,
    coordinates: area.coordinates,
    prompt_id: a.prompt_id,
    engine: a.engine,
    query: a.query,
    run: a.run,
    ...(a.ok
      ? { status: a.text.trim() ? "ok" : "no_answer", fetched_at: a.fetched_at, answer_text: a.text, citations: a.citations, place_cards: a.places }
      : { status: "error", error: a.error }),
  }));
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, `raw-${DAY2}.json`), JSON.stringify(raw, null, 2));
  console.log(`wrote ${raw.length} answers, ${raw.filter((r) => r.status !== "ok").length} not ok`);
}

async function analyze(OUT: string, DAY1: string, prompts: Prompt[], businesses: Business[], raw1: RawAnswer[]) {
  const later = (await readdir(OUT).catch(() => [] as string[])).filter((f) => /^raw-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().pop();
  const DAY2 = later?.slice(4, 14) ?? "";
  const raw2 = later ? await read<RawAnswer[]>(path.join(OUT, later)) : [];
  const roster = new Roster(businesses[0]!, businesses.slice(1));
  const rows = [...score(raw1, DAY1, roster), ...score(raw2, DAY2, roster)];
  const ids = prompts.map((p) => p.id);
  const name = (id: string) => roster.all().find((b) => b.id === id)?.name ?? id;

  const label = (e: EngineId) => (e === "chatgpt" ? "ChatGPT" : "Google AI Mode");
  const lanes = [
    ...[...new Set(raw1.map((r) => r.engine))].sort().map((engine) => ({ label: `${label(engine)}, ${DAY1}`, engine, days: [DAY1] })),
    ...[...new Set(raw2.map((r) => r.engine))].sort().map((engine) => ({ label: `${label(engine)}, ${DAY2}`, engine, days: [DAY2] })),
  ];

  const result: Record<string, unknown> = {
    questions: ids.length,
    target: businesses[0]!.id,
    days: raw2.length ? [DAY1, DAY2] : [DAY1],
    roster_note: "One roster from businesses.json scores every answer, so both days count names the same way. It can differ slightly from the audit's real.json, which grew its roster while scoring.",
    lanes: [] as unknown[],
  };

  for (const lane of lanes) {
    const mine = rows.filter((r) => r.engine === lane.engine && lane.days.includes(r.day));
    const runs = [...new Set(mine.map((r) => r.run))].sort();
    const runPairs: Array<[string, string]> = [];
    for (const a of runs) for (const b of runs) if (a < b) runPairs.push([`${lane.days[0]}|${a}`, `${lane.days[0]}|${b}`]);
    const counts = new Map<string, number[]>();
    for (const run of runs) {
      for (const r of mine.filter((x) => x.run === run && x.ok)) {
        for (const id of new Set(r.named)) {
          const c = counts.get(id) ?? runs.map(() => 0);
          c[runs.indexOf(run)]! += 1;
          counts.set(id, c);
        }
      }
    }
    // Businesses named for at least a tenth of the questions (5 of 50) in an average run: enough to have a noise floor.
    const regulars = [...counts.entries()]
      .filter(([, c]) => mean(c) >= REGULAR * ids.length)
      .sort((a, b) => mean(b[1]) - mean(a[1]))
      .map(([id, c]) => ({
        id,
        name: name(id),
        named_per_run: c,
        spread: Math.max(...c) - Math.min(...c),
        check_noise: checkNoise(mine, id, runPairs, ids),
      }));
    const pooled = (n: "moved_1" | "moved_2" | "moved_3") => round(mean(regulars.map((r) => r.check_noise[n])));
    (result.lanes as unknown[]).push({
      lane: lane.label,
      answers: mine.length,
      ok: mine.filter((r) => r.ok).length,
      target_named_per_run: runs.map((run) => mine.filter((r) => r.run === run && r.named.includes(businesses[0]!.id)).length),
      same_day: similarity(pairs(mine, false)),
      regulars: regulars.length,
      check_noise_pooled: { moved_1: pooled("moved_1"), moved_2: pooled("moved_2"), moved_3: pooled("moved_3"), p95_max: Math.max(...regulars.map((r) => r.check_noise.p95)) },
      businesses: regulars,
    });
  }

  if (raw2.length) {
    const ai = rows.filter((r) => r.engine === "google_ai_mode");
    const acrossPairs: Array<[string, string]> = [];
    const runsOf = (day: string) => [...new Set(ai.filter((r) => r.day === day).map((r) => r.run))];
    for (const a of runsOf(DAY1)) for (const b of runsOf(DAY2)) acrossPairs.push([`${DAY1}|${a}`, `${DAY2}|${b}`]);
    const rate = (day: string, id: string) => {
      const day_rows = ai.filter((r) => r.day === day && r.ok);
      return day_rows.filter((r) => r.named.includes(id)).length / day_rows.length;
    };
    const all = new Set(ai.flatMap((r) => r.named));
    const moved = [...all]
      .map((id) => ({ id, name: name(id), [DAY1]: round(rate(DAY1, id)), [DAY2]: round(rate(DAY2, id)), change: round(rate(DAY2, id) - rate(DAY1, id)) }))
      .filter((m) => Math.max(m[DAY1] as number, m[DAY2] as number) >= 0.1)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    const regulars = moved.filter((m) => Math.max(m[DAY1] as number, m[DAY2] as number) >= REGULAR);
    result.day_to_day = {
      lane: "Google AI Mode",
      a_day_apart: similarity(pairs(ai, true)),
      check_noise_pooled: (() => {
        const n = regulars.map((m) => checkNoise(ai, m.id, acrossPairs, ids));
        return { businesses: n.length, moved_1: round(mean(n.map((x) => x.moved_1))), moved_2: round(mean(n.map((x) => x.moved_2))), moved_3: round(mean(n.map((x) => x.moved_3))) };
      })(),
      rate_changes: moved,
    };
  }

  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, "summary.json"), JSON.stringify(result, null, 2));
  return result;
}

async function main() {
  const [dir, mode] = process.argv.slice(2);
  if (!dir || (mode && mode !== "collect")) throw new Error("Usage: real-variance.ts <export-dir> [collect]");
  const out = path.join(dir, "variance");
  const [prompts, businesses, raw1] = await Promise.all([
    read<Prompt[]>(path.join(dir, "prompts.json")),
    read<Business[]>(path.join(dir, "businesses.json")),
    read<RawAnswer[]>(path.join(dir, "raw.json")),
  ]);
  const day1 = raw1.map((r) => r.fetched_at).filter(Boolean).sort()[0]!.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (mode === "collect") {
    if (today === day1) throw new Error(`The audit is from today (${day1}); collect a later day to see day-to-day change`);
    await collect(out, today, prompts, raw1, businesses[0]!.id);
  }
  const result = await analyze(out, day1, prompts, businesses, raw1);
  console.log(JSON.stringify(result, (k, v) => (k === "businesses" || k === "rate_changes" ? `[${v.length}]` : v), 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

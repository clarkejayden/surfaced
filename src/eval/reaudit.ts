/**
 * Re-audit after a fix: ask the real engines every audit question again and say
 * whether the business is named more often than before, beyond normal drift.
 * Works on any business's audit export (prompts.json, businesses.json, raw.json).
 *
 *   NODE_USE_ENV_PROXY=1 STRING_API_KEY=... OPENAI_API_KEY=... \
 *     npx tsx src/eval/reaudit.ts <export-dir> collect [--engines google_ai_mode,chatgpt] [--label "posts live"]
 *   npx tsx src/eval/reaudit.ts <export-dir> [--after <raw file>] [--dry]   # analysis only, no calls; --dry writes nothing
 *
 * `collect` asks every question on each engine, as many runs as the audit had,
 * from the audit's spot, and saves <export-dir>/reaudit/raw-<today>.json.
 *
 * Before = every earlier real answer: the audit's raw.json plus any
 * variance/raw-*.json (unedited repeat days). After = the newest reaudit file
 * (or --after). For each engine it reports:
 * - answers naming the business, before (per day) and after;
 * - questions where most answers name it (the dashboard's re-check rule);
 * - the change in points: mean over questions of (share of answers naming it
 *   after − before), with a 95% range from resampling questions;
 * - drift with nothing changed: the same figure between the first and last
 *   unedited days, where an engine has two;
 * - a verdict: "gain" or "loss" when the range excludes zero, the change is at
 *   least 5 points and bigger than the drift's own range; otherwise "normal variation";
 * - the other businesses that moved most, and answers citing the business's site.
 * Writes <export-dir>/reaudit/summary-<after day>.json.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AreaSpec } from "../engines/index.js";
import { collectAnswers } from "../pipeline/audit.js";
import { compareChecks } from "../pipeline/recheck.js";
import { domainOf, Roster } from "../pipeline/roster.js";
import type { Business, EngineId, Prompt } from "../shared/types.js";
import { rng, score, type RawAnswer, type Scored } from "./real-variance.js";

const DRAWS = 2000;
const SEED = 19;
const round = (x: number, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);

/** Share of ok answers per question that name `id`. Questions with no ok answer are left out. */
export function rates(rows: Scored[], id: string): Map<string, number> {
  const by = new Map<string, { yes: number; all: number }>();
  for (const r of rows) {
    if (!r.ok) continue;
    const q = by.get(r.prompt) ?? { yes: 0, all: 0 };
    q.all++;
    if (r.named.includes(id)) q.yes++;
    by.set(r.prompt, q);
  }
  return new Map([...by].map(([p, q]) => [p, q.yes / q.all]));
}

/**
 * Change in points (0–100) between two sides, over the questions both answered:
 * mean of per-question differences, with a 95% range from resampling questions.
 */
export function change(before: Scored[], after: Scored[], id: string, draws = DRAWS, seed = SEED) {
  const b = rates(before, id), a = rates(after, id);
  const diffs = [...b.keys()].filter((p) => a.has(p)).map((p) => a.get(p)! - b.get(p)!);
  if (!diffs.length) return { questions: 0, points: NaN, low: NaN, high: NaN };
  const next = rng(seed);
  const sims: number[] = [];
  for (let i = 0; i < draws; i++) {
    let s = 0;
    for (let j = 0; j < diffs.length; j++) s += diffs[Math.floor(next() * diffs.length)]!;
    sims.push(s / diffs.length);
  }
  sims.sort((x, y) => x - y);
  return {
    questions: diffs.length,
    points: round(100 * mean(diffs)),
    low: round(100 * sims[Math.floor(0.025 * (draws - 1))]!),
    high: round(100 * sims[Math.ceil(0.975 * (draws - 1))]!),
  };
}

export type Verdict = "gain" | "loss" | "normal variation";

/** Smallest change that counts: on Quad's two unedited days, 2 of 44 businesses moved 3-4 points with ranges excluding zero. */
export const MIN_POINTS = 5;

/**
 * Gain or loss only if the range excludes zero, the change is at least MIN_POINTS,
 * and it clears the no-change drift's range where one was measured.
 */
export function verdict(c: { points: number; low: number; high: number }, drift?: { low: number; high: number }): Verdict {
  if (c.low > 0 && c.points >= MIN_POINTS && (!drift || c.points > drift.high)) return "gain";
  if (c.high < 0 && c.points <= -MIN_POINTS && (!drift || c.points < drift.low)) return "loss";
  return "normal variation";
}

interface Day { day: string; file: string; raw: RawAnswer[] }

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;
const dayOf = (raw: RawAnswer[]) => raw.map((r) => r.fetched_at).filter(Boolean).sort()[0]?.slice(0, 10) ?? "unknown";
const rawFiles = async (dir: string) =>
  (await readdir(dir).catch(() => [] as string[])).filter((f) => /^raw-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => path.join(dir, f));

async function collect(dir: string, today: string, prompts: Prompt[], audit: RawAnswer[], engines: EngineId[], label?: string) {
  const first = audit[0] as RawAnswer & { area: string; location: string; coordinates: AreaSpec["coordinates"]; target_id: string };
  const area: AreaSpec = { location: first.location, coordinates: first.coordinates };
  const runs = Math.max(1, new Set(audit.map((r) => r.run)).size);
  console.log(`asking ${prompts.length} questions x ${runs} runs on ${engines.join(", ")} from ${area.location}`);
  const answers = await collectAnswers({
    prompts, engines, runs, area, concurrency: 4, asOf: today,
    onAnswer: (a, done, total) => {
      if (!a.ok) console.warn(`  error ${a.engine} ${a.prompt_id} run ${a.run}: ${a.error}`);
      if (done % 25 === 0 || done === total) console.log(`  ${done}/${total}`);
    },
  });
  const raw = answers.map((a) => ({
    target_id: first.target_id, area: first.area, location: area.location, coordinates: area.coordinates,
    prompt_id: a.prompt_id, engine: a.engine, query: a.query, run: a.run, ...(label ? { label } : {}),
    ...(a.ok
      ? { status: a.text.trim() ? "ok" : "no_answer", fetched_at: a.fetched_at, answer_text: a.text, citations: a.citations, place_cards: a.places }
      : { status: "error", error: a.error }),
  }));
  const out = path.join(dir, "reaudit");
  await mkdir(out, { recursive: true });
  const file = path.join(out, `raw-${today}.json`);
  await writeFile(file, JSON.stringify(raw, null, 2));
  console.log(`wrote ${raw.length} answers to ${file}, ${raw.filter((r) => r.status !== "ok").length} not ok`);
  return file;
}

export async function analyze(dir: string, afterFile?: string, write = true) {
  const [prompts, businesses, audit] = await Promise.all([
    read<Prompt[]>(path.join(dir, "prompts.json")),
    read<Business[]>(path.join(dir, "businesses.json")),
    read<RawAnswer[]>(path.join(dir, "raw.json")),
  ]);
  const reaudits = await rawFiles(path.join(dir, "reaudit"));
  const after = afterFile ?? reaudits.at(-1);
  if (!after) throw new Error(`No re-audit yet: run "reaudit.ts ${dir} collect" first (or pass --after <raw file>)`);
  const resolved = path.resolve(after);
  const unedited = [path.join(dir, "raw.json"), ...(await rawFiles(path.join(dir, "variance")))].filter((f) => path.resolve(f) !== resolved);
  const beforeDays: Day[] = await Promise.all(unedited.map(async (file) => {
    const raw = file === path.join(dir, "raw.json") ? audit : await read<RawAnswer[]>(file);
    return { day: dayOf(raw), file, raw };
  }));
  const afterRaw = await read<RawAnswer[]>(after);
  const afterDay = dayOf(afterRaw);

  const target = businesses[0]!;
  const roster = new Roster(target, businesses.slice(1));
  const name = (id: string) => roster.all().find((b) => b.id === id)?.name ?? id;
  const ownSites = new Set(target.domains.map((d) => d.replace(/^www\./, "").toLowerCase()));
  const promptText = new Map(prompts.map((p) => [p.id, p.text]));

  const engines = [...new Set(afterRaw.map((r) => r.engine))].sort();
  const lanes = engines.map((engine) => {
    const days = beforeDays
      .map((d) => ({ day: d.day, rows: score(d.raw.filter((r) => r.engine === engine), d.day, roster) }))
      .filter((d) => d.rows.length)
      .sort((x, y) => x.day.localeCompare(y.day));
    const before = days.flatMap((d) => d.rows);
    const now = score(afterRaw.filter((r) => r.engine === engine), afterDay, roster);
    const named = (rows: Scored[]) => ({ named: rows.filter((r) => r.ok && r.named.includes(target.id)).length, of: rows.filter((r) => r.ok).length });
    const c = change(before, now, target.id);
    const drift = days.length >= 2 ? change(days[0]!.rows, days.at(-1)!.rows, target.id) : undefined;
    const like = (rows: Scored[]) => rows.filter((r) => r.ok).map((r) => ({
      prompt_id: r.prompt, prompt: promptText.get(r.prompt) ?? r.prompt, named_target: r.named.includes(target.id), named: r.named.map(name),
    }));
    const q = compareChecks(like(before), like(now), name(target.id));
    const others = [...new Set([...before, ...now].flatMap((r) => r.named))]
      .filter((id) => id !== target.id)
      .map((id) => ({ id, name: name(id), ...change(before, now, id, 400) }))
      .filter((x) => x.questions && Math.abs(x.points) >= 2)
      .sort((x, y) => Math.abs(y.points) - Math.abs(x.points))
      .slice(0, 8);
    const citesOwn = (rows: RawAnswer[]) => rows.filter((r) => (r.citations ?? []).some((x) => ownSites.has(domainOf(x.url) ?? ""))).length;
    return {
      engine,
      before_days: days.map((d) => ({ day: d.day, ...named(d.rows) })),
      after: { day: afterDay, ...named(now), errors: now.filter((r) => !r.ok).length },
      questions_named: { of: q.questions, before: q.before, after: q.after,
        gained: q.gained.map((g) => ({ prompt: g.prompt, was_picked: g.picked })), lost: q.lost.map((l) => ({ prompt: l.prompt, now_picked: l.picked })) },
      change: c,
      drift_unedited: drift ? { from: days[0]!.day, to: days.at(-1)!.day, ...drift } : null,
      verdict: verdict(c, drift),
      cites_own_site: { site: [...ownSites].join(", "), before: citesOwn(beforeDays.flatMap((d) => d.raw.filter((r) => r.engine === engine))), after: citesOwn(afterRaw.filter((r) => r.engine === engine)) },
      others_moved: others,
    };
  });
  const summary = { target: target.id, name: target.name, after_file: path.relative(dir, after), before_files: beforeDays.map((d) => path.relative(dir, d.file)), lanes };
  const file = path.join(dir, "reaudit", `summary-${afterDay}.json`);
  if (write) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(summary, null, 2) + "\n");
  }
  return { summary, file: write ? file : null };
}

export function report(s: Awaited<ReturnType<typeof analyze>>["summary"]): string {
  const label = (e: string) => (e === "chatgpt" ? "ChatGPT" : "Google AI Mode");
  const lines = [`Re-audit for ${s.name} (${s.after_file} against ${s.before_files.join(", ")})`];
  for (const l of s.lanes) {
    lines.push("", `${label(l.engine)}: ${l.verdict.toUpperCase()}`);
    lines.push(`  answers naming ${s.name}: before ${l.before_days.map((d) => `${d.named}/${d.of} (${d.day})`).join(", ")}; after ${l.after.named}/${l.after.of} (${l.after.day})${l.after.errors ? `, ${l.after.errors} errors` : ""}`);
    lines.push(`  questions where most answers name it: ${l.questions_named.before} -> ${l.questions_named.after} of ${l.questions_named.of}`);
    lines.push(`  change: ${l.change.points >= 0 ? "+" : ""}${l.change.points} points (95% range ${l.change.low} to ${l.change.high}) on ${l.change.questions} questions`);
    lines.push(l.drift_unedited
      ? `  drift with nothing changed (${l.drift_unedited.from} -> ${l.drift_unedited.to}): ${l.drift_unedited.points} points (${l.drift_unedited.low} to ${l.drift_unedited.high})`
      : "  drift with nothing changed: not measured for this engine (only one earlier day)");
    if (l.cites_own_site.site) lines.push(`  answers citing ${l.cites_own_site.site}: ${l.cites_own_site.before} before, ${l.cites_own_site.after} after`);
    for (const g of l.questions_named.gained) lines.push(`  + now named: "${g.prompt}" (was: ${g.was_picked.join(", ") || "nobody"})`);
    for (const x of l.questions_named.lost) lines.push(`  - no longer named: "${x.prompt}" (now: ${x.now_picked.join(", ") || "nobody"})`);
    if (l.others_moved.length) lines.push(`  others that moved: ${l.others_moved.map((o) => `${o.name} ${o.points >= 0 ? "+" : ""}${o.points}`).join(", ")}`);
  }
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const [dir, mode] = args;
  if (!dir || (mode && !mode.startsWith("--") && mode !== "collect")) {
    throw new Error("Usage: reaudit.ts <export-dir> [collect] [--engines google_ai_mode,chatgpt] [--label text] [--after raw-file] [--dry]");
  }
  let after = flag("--after");
  if (mode === "collect") {
    const [prompts, audit] = await Promise.all([read<Prompt[]>(path.join(dir, "prompts.json")), read<RawAnswer[]>(path.join(dir, "raw.json"))]);
    const engines = (flag("--engines")?.split(",") ?? [...new Set(audit.map((r) => r.engine))]) as EngineId[];
    after = await collect(dir, new Date().toISOString().slice(0, 10), prompts, audit, engines, flag("--label"));
  }
  const { summary, file } = await analyze(dir, after, !args.includes("--dry"));
  console.log(report(summary));
  if (file) console.log(`\nwrote ${file}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

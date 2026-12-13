/**
 * Monitoring: what changed between a business's saved checks (audit batches),
 * as history and alerts an owner can act on. All from real Google AI Mode /
 * ChatGPT answers the site has already collected; nothing here is simulated.
 *
 *  - History: per check, the share of questions where AI names you (a question
 *    counts when most of its answers do), so quick and full checks line up.
 *  - Alerts, latest check vs the one before: a competitor overtakes you, you
 *    drop out of (or newly appear in) questions by more than normal run-to-run
 *    variation (smaller flips get one calm "within normal variation" line), AI
 *    states a new wrong fact, or fixes one it had wrong.
 */
import type { AccuracyLabel, AnswerRecord, Business, EngineId, Prompt } from "../shared/types.js";
import { ENGINE_LABELS } from "./build.js";
import { compareChecks, type AnswerLike } from "./recheck.js";

export interface BatchLike {
  key: string;
  created_at: string;
  mode: "fast" | "full";
  business_id: string;
  files: Record<string, unknown>;
  facts?: Array<{ question_id: string; label: AccuracyLabel; said: string | null; truth: string }>;
}

export interface HistoryPoint {
  key: string;
  created_at: string;
  mode: "fast" | "full";
  questions: number;
  named: number;
  rate: number | null;
  /** The check replayed cached answers (most fetched over an hour before it ran): not a new measurement. */
  replayed: boolean;
}

/** A check whose answers were mostly fetched over an hour before it ran replayed the cache. */
export function isReplay(b: BatchLike): boolean {
  const raw = (b.files["raw.json"] as Array<{ fetched_at?: string }> | undefined) ?? [];
  const times = raw.map((r) => r.fetched_at).filter((t): t is string => !!t);
  if (!times.length) return false;
  const ran = new Date(b.created_at).getTime();
  const old = times.filter((t) => ran - new Date(t).getTime() > 3600_000).length;
  return old * 2 > times.length;
}

/** The questions a check asked, folded so wording case and spacing don't matter. */
function questionSet(b: BatchLike): Set<string> {
  const prompts = (b.files["prompts.json"] as Prompt[] | undefined) ?? [];
  return new Set(prompts.map((p) => p.text.toLowerCase().replace(/\s+/g, " ").trim()));
}

/**
 * Two checks asked largely the same questions, so their results can be compared:
 * at least half of the smaller set is in the other (a quick check's 10 are part
 * of a full check's 50). A business whose questions were rewritten for it (the
 * agent's own grid) isn't compared with checks that asked the old ones.
 */
export function sameQuestions(a: BatchLike, b: BatchLike): boolean {
  const x = questionSet(a);
  const y = questionSet(b);
  // Checks saved without their questions: nothing to go on, so keep comparing them as before.
  if (!x.size || !y.size) return true;
  let shared = 0;
  for (const q of x) if (y.has(q)) shared++;
  return shared * 2 >= Math.min(x.size, y.size);
}

/** The checks comparable with the latest one, oldest first (the latest included). */
export function comparableChecks<B extends BatchLike>(batches: B[]): B[] {
  const last = batches.at(-1);
  return last ? batches.filter((b) => sameQuestions(b, last)) : [];
}

/** The two latest checks that measured something new, to compare for alerts. */
export function latestPair<B extends BatchLike>(batches: B[]): [B, B] | null {
  const fresh = batches.filter((b) => !isReplay(b));
  return fresh.length >= 2 ? [fresh.at(-2)!, fresh.at(-1)!] : null;
}

export interface Alert {
  /** "steady": questions flipped, but by no more than real AI does on its own; neither good nor bad news. */
  kind: "overtaken" | "dropped" | "gained" | "steady" | "wrong_fact" | "fixed_fact";
  good: boolean;
  text: string;
  at: string;
}

/** Owner-facing names for the fact questions (matches facts-live.ts). */
const FACT_LABELS: Record<string, string> = {
  address: "address",
  phone: "phone number",
  hours_close_fri: "Friday closing time",
  hours_open_mon: "Monday hours",
  price: "typical main course price",
  reservations: "reservations",
  vegetarian: "vegetarian options",
  accessibility: "wheelchair access",
};

function parts(b: BatchLike) {
  const records = ((b.files["real.json"] as AnswerRecord[] | undefined) ?? []).filter((r) => r.status === "ok");
  const names = new Map(((b.files["businesses.json"] as Business[] | undefined) ?? []).map((x) => [x.id, x.name]));
  const prompts = new Map(((b.files["prompts.json"] as Prompt[] | undefined) ?? []).map((p) => [p.id, p.text]));
  return { records, names, prompts };
}

function asAnswers(b: BatchLike): AnswerLike[] {
  const { records, names, prompts } = parts(b);
  return records.map((r) => ({
    prompt_id: r.prompt,
    prompt: prompts.get(r.prompt) ?? r.prompt,
    named_target: r.businesses_mentioned_in_order.includes(b.business_id),
    named: r.businesses_mentioned_in_order.map((id) => names.get(id) ?? id),
  }));
}

export function historyPoint(b: BatchLike): HistoryPoint {
  const by = new Map<string, { yes: number; all: number }>();
  for (const a of asAnswers(b)) {
    const q = by.get(a.prompt_id) ?? { yes: 0, all: 0 };
    q.all++;
    if (a.named_target) q.yes++;
    by.set(a.prompt_id, q);
  }
  const named = [...by.values()].filter((q) => q.yes * 2 > q.all).length;
  return { key: b.key, created_at: b.created_at, mode: b.mode, questions: by.size, named, rate: by.size ? named / by.size : null, replayed: isReplay(b) };
}

/** Share of answered questions-answers that name each business. */
function mentionRates(b: BatchLike): Map<string, number> {
  const { records } = parts(b);
  const out = new Map<string, number>();
  if (!records.length) return out;
  for (const r of records) for (const id of new Set(r.businesses_mentioned_in_order)) out.set(id, (out.get(id) ?? 0) + 1);
  for (const [id, n] of out) out.set(id, n / records.length);
  return out;
}

interface EngineSide {
  /** Answers naming the business. */
  yes: number;
  all: number;
  /** Other businesses named, by id, with how many answers named each. */
  others: Map<string, number>;
}

/** Per engine, per question: how many answers named the business and whom else they named. */
function perEngine(b: BatchLike): Map<EngineId, Map<string, EngineSide>> {
  const out = new Map<EngineId, Map<string, EngineSide>>();
  for (const r of parts(b).records) {
    const qs = out.get(r.engine) ?? new Map<string, EngineSide>();
    const q = qs.get(r.prompt) ?? { yes: 0, all: 0, others: new Map() };
    q.all++;
    if (r.businesses_mentioned_in_order.includes(b.business_id)) q.yes++;
    for (const id of new Set(r.businesses_mentioned_in_order)) if (id !== b.business_id) q.others.set(id, (q.others.get(id) ?? 0) + 1);
    qs.set(r.prompt, q);
    out.set(r.engine, qs);
  }
  return out;
}

/**
 * Which engine moved a question that flipped overall, for the alert's subject
 * ("ChatGPT stopped naming you…"): each engine that asked it in both checks and
 * flipped the same way on its own (most of its answers naming you, then not, or
 * the reverse). Whom it picks instead comes from those engines' answers on the
 * side where you weren't named. When no single engine flipped on its own (the
 * move only shows pooled), the subject stays "AI" and the pooled picks are kept.
 */
function byEngine(
  prev: Map<EngineId, Map<string, EngineSide>>,
  curr: Map<EngineId, Map<string, EngineSide>>,
  promptId: string,
  dir: "lost" | "gained",
  names: Map<string, string>,
  pooled: string[],
): { who: string; picked: string[] } {
  const engines: EngineId[] = [];
  const others = new Map<string, number>();
  for (const [engine, qs] of curr) {
    const after = qs.get(promptId);
    const before = prev.get(engine)?.get(promptId);
    if (!after || !before) continue;
    const was = before.yes * 2 > before.all;
    const now = after.yes * 2 > after.all;
    if (dir === "lost" ? was && !now : !was && now) {
      engines.push(engine);
      for (const [id, n] of (dir === "lost" ? after : before).others) others.set(id, (others.get(id) ?? 0) + n);
    }
  }
  if (!engines.length) return { who: "AI", picked: pooled };
  engines.sort();
  const picked = [...others].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([id]) => names.get(id) ?? id);
  return { who: engines.map((e) => ENGINE_LABELS[e]).join(" and "), picked: picked.length ? picked : pooled };
}

/** What changed from `prev` to `curr`, worst news first. */
export function alertsBetween(prev: BatchLike, curr: BatchLike, me: string): Alert[] {
  const at = curr.created_at;
  const alerts: Alert[] = [];
  const { names } = parts(curr);

  // A rival clearly ahead of you now, when it wasn't before: at least 10 points
  // ahead and named in 3+ answers (one answer either way is noise), top two only.
  const p = mentionRates(prev);
  const c = mentionRates(curr);
  const answers = parts(curr).records.length;
  const mePrev = p.get(curr.business_id) ?? 0;
  const meNow = c.get(curr.business_id) ?? 0;
  const passed = [...c]
    .filter(([id, rate]) => id !== curr.business_id && rate * answers >= 3 && rate - meNow >= 0.1 && (p.get(id) ?? 0) <= mePrev)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 2);
  for (const [id, rate] of passed) {
    alerts.push({ kind: "overtaken", good: false, at, text: `${names.get(id) ?? id} overtook you: AI now names it in ${Math.round(rate * 100)}% of answers, you in ${Math.round(meNow * 100)}%.` });
  }

  // Questions you dropped out of or newly appear in, only when the overall move is beyond what
  // real AI does on its own with nothing changed (recheck-noise.ts), and only in that direction:
  // otherwise single questions flipping either way are run-to-run noise, not news.
  const diff = compareChecks(asAnswers(prev), asAnswers(curr), me);
  const real = diff.verdict === "likely_real";
  const lost = real && diff.after < diff.before ? diff.lost : [];
  const gained = real && diff.after > diff.before ? diff.gained : [];
  const pb = perEngine(prev);
  const pc = perEngine(curr);
  for (const q of lost) {
    const { who, picked } = byEngine(pb, pc, q.prompt_id, "lost", names, q.picked);
    alerts.push({ kind: "dropped", good: false, at, text: `${who} stopped naming you for “${q.prompt}”${picked.length ? `; it picks ${picked.join(" and ")} now` : ""}.` });
  }
  for (const q of gained) {
    const { who, picked } = byEngine(pb, pc, q.prompt_id, "gained", names, q.picked);
    alerts.push({ kind: "gained", good: true, at, text: `${who} now names you for “${q.prompt}”${picked.length ? ` (it picked ${picked.join(" and ")} before)` : ""}.` });
  }
  if (!real && (diff.gained.length || diff.lost.length)) {
    const flipped = diff.gained.length + diff.lost.length;
    const where =
      diff.after === diff.before
        ? `still named for ${diff.after} of ${diff.questions} questions, though ${flipped} questions changed`
        : `named for ${diff.after} of ${diff.questions} questions, ${diff.after > diff.before ? "up" : "down"} from ${diff.before}`;
    alerts.push({ kind: "steady", good: true, at, text: `Small changes, within normal variation: ${where}. Real AI answers move this much between checks even with nothing changed.` });
  }

  // Facts: new wrong ones, and ones AI fixed.
  const before = new Map((prev.facts ?? []).map((f) => [f.question_id, f]));
  for (const f of curr.facts ?? []) {
    const label = FACT_LABELS[f.question_id] ?? f.question_id;
    const was = before.get(f.question_id);
    if (f.label !== "correct" && (!was || was.label === "correct")) {
      alerts.push({ kind: "wrong_fact", good: false, at, text: f.said ? `AI now says your ${label} is ${f.said}. It's ${f.truth}.` : `AI isn't sure about your ${label} any more. It's ${f.truth}.` });
    }
    if (f.label === "correct" && was && was.label !== "correct") alerts.push({ kind: "fixed_fact", good: true, at, text: `AI has your ${label} right again (${f.truth}).` });
  }

  const order: Alert["kind"][] = ["wrong_fact", "overtaken", "dropped", "gained", "fixed_fact", "steady"];
  return alerts.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** The next weekly check: Fridays at 9am New York time. */
export function nextWeeklyCheck(from = new Date()): Date {
  const ny = new Date(from.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const offset = from.getTime() - ny.getTime();
  const next = new Date(ny);
  next.setHours(9, 0, 0, 0);
  const days = (5 - ny.getDay() + 7) % 7;
  next.setDate(ny.getDate() + days);
  if (next <= ny) next.setDate(next.getDate() + 7);
  return new Date(next.getTime() + offset);
}

/**
 * Held-out lift (2b). Paired runs through the simulator: before and after use the
 * same frozen sources, the same shuffled orders and the same seed, so only the
 * changed page differs (Kian's answer 4, approach D in the planning doc).
 *
 * - The winning fix is chosen on tuning prompts only; its lift is reported on
 *   held-out prompts only. Candidates are never run on held-out prompts, so
 *   nothing about them can leak into the choice.
 * - Each prompt is one data point. The 95% range comes from resampling prompts.
 * - A lift counts as real only if it is at least 10 points AND a "should do
 *   nothing" edit (the negative control) shows no lift on the same prompts.
 * - Always "predicted" visibility, never "real" visibility.
 */
import { scoreVisibility, type RateWithCounts } from "../scoring/score.js";
import type { AnswerRecord, Business, EngineId, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";

export const MIN_REAL_LIFT_POINTS = 10;

export interface PairedOptions {
  /** Fast mode passes ["google_ai_mode"] only. */
  engines: EngineId[];
  /** Shuffled source orders per prompt: 3 in fast mode, 10 in full runs. */
  orders: number;
  seed: number;
  /** Bootstrap resamples for the 95% range. */
  resamples?: number;
}

/** Run one snapshot set on the given prompts for every engine. */
export async function runSet(
  simulate: SimulateFn,
  prompts: Prompt[],
  set: SnapshotSet,
  opts: PairedOptions,
): Promise<AnswerRecord[]> {
  if (prompts.length === 0) return [];
  const perEngine = await Promise.all(
    opts.engines.map((engine) => simulate(prompts, set, { engine, orders: opts.orders, seed: opts.seed })),
  );
  return perEngine.flat();
}

export interface LiftEstimate {
  prompt_ids: string[];
  before: RateWithCounts;
  after: RateWithCounts;
  /** after minus before, in percentage points; null when either side has no scored answers. */
  lift_points: number | null;
  /** 95% range from resampling prompts, in points. */
  range95: [number, number] | null;
}

/** Small seeded PRNG (mulberry32) so ranges are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Per-prompt counts of scored answers and answers naming the target. */
function perPrompt(records: AnswerRecord[], target: Business): Map<string, { named: number; scored: number }> {
  const m = new Map<string, { named: number; scored: number }>();
  for (const r of records) {
    if (r.status !== "ok") continue;
    const c = m.get(r.prompt) ?? { named: 0, scored: 0 };
    c.scored++;
    if (r.businesses_mentioned_in_order.includes(target.id)) c.named++;
    m.set(r.prompt, c);
  }
  return m;
}

/**
 * Mention-rate lift on a set of prompts. The point estimate uses the shared
 * scoring script (pooled over all answers); the range resamples prompts with
 * replacement and recomputes the pooled rates.
 */
export function estimateLift(
  before: AnswerRecord[],
  after: AnswerRecord[],
  promptIds: string[],
  target: Business,
  resamples = 2000,
  seed = 1,
): LiftEstimate {
  const ids = new Set(promptIds);
  const b = before.filter((r) => ids.has(r.prompt));
  const a = after.filter((r) => ids.has(r.prompt));
  const sb = scoreVisibility(b, target).mention;
  const sa = scoreVisibility(a, target).mention;
  const lift_points = sb.rate === null || sa.rate === null ? null : (sa.rate - sb.rate) * 100;

  let range95: [number, number] | null = null;
  if (lift_points !== null && promptIds.length > 0) {
    const pb = perPrompt(b, target);
    const pa = perPrompt(a, target);
    const rand = rng(seed);
    const lifts: number[] = [];
    for (let i = 0; i < resamples; i++) {
      let nb = 0, db = 0, na = 0, da = 0;
      for (let j = 0; j < promptIds.length; j++) {
        const id = promptIds[Math.floor(rand() * promptIds.length)]!;
        const x = pb.get(id);
        const y = pa.get(id);
        if (x) { nb += x.named; db += x.scored; }
        if (y) { na += y.named; da += y.scored; }
      }
      if (db > 0 && da > 0) lifts.push((na / da - nb / db) * 100);
    }
    lifts.sort((p, q) => p - q);
    if (lifts.length) range95 = [quantile(lifts, 0.025), quantile(lifts, 0.975)];
  }
  return { prompt_ids: promptIds, before: sb, after: sa, lift_points, range95 };
}

export interface LiftVerdict {
  real: boolean;
  reasons: string[];
}

/**
 * Kian's rule: real only if the lift is >= 10 points and the negative control
 * shows no lift. "No lift" for the control means under 10 points with a 95%
 * range that includes zero.
 */
export function judgeLift(fix: LiftEstimate, negativeControl: LiftEstimate): LiftVerdict {
  const reasons: string[] = [];
  if (fix.lift_points === null) reasons.push("Fix not measured: no scored answers");
  else if (fix.lift_points < MIN_REAL_LIFT_POINTS)
    reasons.push(`Lift ${fix.lift_points.toFixed(1)} points is under the ${MIN_REAL_LIFT_POINTS}-point bar`);

  const c = negativeControl;
  if (c.lift_points === null) reasons.push("Negative control not measured");
  else if (Math.abs(c.lift_points) >= MIN_REAL_LIFT_POINTS)
    reasons.push(`Negative control moved ${c.lift_points.toFixed(1)} points, so the simulator is too noisy here`);
  else if (c.range95 && (c.range95[0] > 0 || c.range95[1] < 0))
    reasons.push("Negative control's 95% range excludes zero");

  return { real: reasons.length === 0, reasons };
}

export interface Candidate {
  id: string; // strategy id, e.g. "answer_first_faq"
  label: string;
  set: SnapshotSet;
}

export interface TournamentResult {
  /** Tuning-prompt lift for every candidate: used only to pick the winner. */
  tuning: Array<{ id: string; label: string; lift: LiftEstimate }>;
  winner: { id: string; label: string } | null;
  /** The number to report: winner's lift on held-out prompts. */
  heldout: LiftEstimate | null;
  negative_control: LiftEstimate | null;
  verdict: LiftVerdict | null;
  /** All answer records, so the dashboard can show traces. */
  records: { baseline: AnswerRecord[]; candidates: Record<string, AnswerRecord[]>; negative_control: AnswerRecord[] };
}

/**
 * Pick the best fix on tuning prompts, then measure it once on held-out prompts
 * next to the negative control. Call budget in fast mode (10 prompts, 3 orders,
 * AI Mode only, 3 candidates): 30 baseline + 54 tuning + 12 winner + 12 control = 108.
 */
export async function runFixTournament(args: {
  simulate: SimulateFn;
  prompts: Prompt[];
  target: Business;
  baseline: SnapshotSet;
  candidates: Candidate[];
  negativeControl: SnapshotSet;
  options: PairedOptions;
}): Promise<TournamentResult> {
  const { simulate, prompts, target, baseline, candidates, negativeControl, options } = args;
  const tuningPrompts = prompts.filter((p) => p.split === "tuning");
  const heldoutPrompts = prompts.filter((p) => p.split === "holdout");
  const tuningIds = tuningPrompts.map((p) => p.id);
  const heldoutIds = heldoutPrompts.map((p) => p.id);
  const resamples = options.resamples ?? 2000;

  const [base, ...candRecs] = await Promise.all([
    runSet(simulate, prompts, baseline, options),
    ...candidates.map((c) => runSet(simulate, tuningPrompts, c.set, options)),
  ]);

  const tuning = candidates.map((c, i) => ({
    id: c.id,
    label: c.label,
    lift: estimateLift(base!, candRecs[i]!, tuningIds, target, resamples, options.seed),
  }));
  const records = {
    baseline: base!,
    candidates: Object.fromEntries(candidates.map((c, i) => [c.id, candRecs[i]!])),
    negative_control: [] as AnswerRecord[],
  };

  let best = -1;
  tuning.forEach((t, i) => {
    const l = t.lift.lift_points ?? -Infinity;
    if (best < 0 || l > (tuning[best]!.lift.lift_points ?? -Infinity)) best = i;
  });
  if (best < 0 || heldoutIds.length === 0) {
    return { tuning, winner: null, heldout: null, negative_control: null, verdict: null, records };
  }

  const winner = candidates[best]!;
  const [winHeld, ctrlHeld] = await Promise.all([
    runSet(simulate, heldoutPrompts, winner.set, options),
    runSet(simulate, heldoutPrompts, negativeControl, options),
  ]);
  records.candidates[winner.id] = [...records.candidates[winner.id]!, ...winHeld];
  records.negative_control = ctrlHeld;

  const heldout = estimateLift(base!, winHeld, heldoutIds, target, resamples, options.seed);
  const negative_control = estimateLift(base!, ctrlHeld, heldoutIds, target, resamples, options.seed);
  return {
    tuning,
    winner: { id: winner.id, label: winner.label },
    heldout,
    negative_control,
    verdict: judgeLift(heldout, negative_control),
    records,
  };
}

export function formatLift(l: LiftEstimate): string {
  if (l.lift_points === null) return "Not measured";
  const sign = l.lift_points >= 0 ? "+" : "";
  const range = l.range95 ? ` (95% range ${l.range95[0].toFixed(1)} to ${l.range95[1].toFixed(1)})` : "";
  return `Predicted ${sign}${l.lift_points.toFixed(1)} points: named in ${l.before.count} of ${l.before.of} before, ${l.after.count} of ${l.after.of} after${range}`;
}

/**
 * Is a re-check's change real, or the run-to-run noise of real AI answers?
 *
 * Real AI doesn't give the same answer twice. With nothing changed, a business
 * named for 8 of 10 questions in one check can be named for 9 in the next. This
 * works out, for the shape of a comparison (how many questions, how many answers
 * per question on each side) and how often AI names the business, how big a
 * change unchanged checks reach only rarely (10% of the time, split between up
 * and down: FALSE_ALARM). Anything at least that big is "likely real".
 *
 * The model, in plain words:
 * - Each question has its own chance p of an answer naming the business. Some
 *   questions almost always name it, some almost never, a few are a coin flip.
 * - Those chances follow a Beta distribution whose average is the business's
 *   naming rate (from the before check, its baseline) and whose spread comes from
 *   how often two answers to the same question agree: the business's own repeat
 *   answers when a check asked questions more than once (estimateAgreement),
 *   pulled toward ANSWER_AGREEMENT, measured on the Quad export.
 * - A side counts a question as named when most of its answers name the
 *   business, as compareChecks does. More answers per side means a steadier
 *   majority, so less noise.
 * - "Nothing changed" means both sides draw from the same p for each question.
 *   The before−after difference is then a sum of per-question −1/0/+1 terms,
 *   whose exact distribution we get by convolution: no simulation, no randomness.
 */

/**
 * How alike two answers to the same question are, for the same business,
 * beyond what its overall naming rate explains: the intra-class correlation of
 * "names the business" across repeat answers. 0 would mean every answer is a
 * fresh coin flip at the business's rate; 1 that each question always gets the
 * same answer. Measured on Google AI Mode for the Quad export (Columbia, 50
 * questions, 3 runs on each of 2 days, businesses named for 5+ questions a run):
 * 0.46. ChatGPT is steadier (0.61), so this errs on the noisy side.
 * Re-measured by recheck-noise.test.ts from the raw answers.
 */
export const ANSWER_AGREEMENT = 0.46;

/**
 * Share of unchanged comparisons we accept being called "likely real" (both directions
 * together). 10% rather than 5% so a 3-of-10 move counts for most businesses on
 * single answers; on the real Quad data the model is conservative enough that under
 * 5% of unchanged re-checks are actually called likely real.
 */
export const FALSE_ALARM = 0.1;

/** How many answers each side has for one question. */
export interface QuestionShape {
  before: number;
  after: number;
}

export interface ChangeNoise {
  /** P(after − before = d) for d = −questions..questions, with nothing changed; index d + questions. */
  dist: number[];
  /** Smallest rise unchanged checks reach no more than FALSE_ALARM / 2 of the time; null if none can. */
  up: number | null;
  /** Smallest drop (as a positive number) unchanged checks reach no more than FALSE_ALARM / 2 of the time; null if none can. */
  down: number | null;
}

/** a(a+1)...(a+n−1). */
function rising(a: number, n: number): number {
  let r = 1;
  for (let i = 0; i < n; i++) r *= a + i;
  return r;
}

function choose(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** E[p^x (1−p)^y] for p ~ Beta(a, b). */
function moment(a: number, b: number, x: number, y: number): number {
  return (rising(a, x) * rising(b, y)) / rising(a + b, x + y);
}

/** Binomial terms of "most of n answers name it" (named) or not (unnamed), as [count of yes, weight]. */
function majority(n: number, named: boolean): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let k = 0; k <= n; k++) if (k * 2 > n === named) out.push([k, choose(n, k)]);
  return out;
}

/** P(the question flips from not named to named) and the reverse, with nothing changed. */
function flips(q: QuestionShape, a: number, b: number): { up: number; down: number } {
  const both = (before: boolean, after: boolean) => {
    let s = 0;
    for (const [kb, wb] of majority(q.before, before)) {
      for (const [ka, wa] of majority(q.after, after)) s += wb * wa * moment(a, b, kb + ka, q.before + q.after - kb - ka);
    }
    return s;
  };
  return { up: both(false, true), down: both(true, false) };
}

/**
 * The spread of after − before with nothing changed, for a business AI names in
 * `rate` of answers, and the smallest change in each direction that is beyond it.
 */
export function changeNoise(questions: QuestionShape[], rate: number, agreement = ANSWER_AGREEMENT, falseAlarm = FALSE_ALARM): ChangeNoise {
  const n = questions.length;
  const r = Math.min(Math.max(rate, 1e-9), 1 - 1e-9);
  const nu = (1 - agreement) / agreement;
  const a = r * nu;
  const b = (1 - r) * nu;
  let dist = [1];
  for (const q of questions) {
    if (q.before < 1 || q.after < 1) continue;
    const { up, down } = flips(q, a, b);
    const next = new Array<number>(dist.length + 2).fill(0);
    dist.forEach((p, i) => {
      next[i]! += p * down;
      next[i + 1]! += p * (1 - up - down);
      next[i + 2]! += p * up;
    });
    dist = next;
  }
  // Pad to −n..n so the index is always d + n.
  const pad = (2 * n + 1 - dist.length) / 2;
  dist = [...new Array<number>(pad).fill(0), ...dist, ...new Array<number>(pad).fill(0)];
  const tail = falseAlarm / 2;
  let up: number | null = null;
  let down: number | null = null;
  for (let t = n; t >= 1; t--) {
    let pu = 0;
    let pd = 0;
    for (let d = t; d <= n; d++) {
      pu += dist[n + d]!;
      pd += dist[n - d]!;
    }
    if (pu <= tail) up = t;
    if (pd <= tail) down = t;
  }
  return { dist, up, down };
}

/** How often a business is named, from the baseline's answers: (named + ½) / (answers + 1), so never-named gives a small rate, not zero. */
export function namingRate(named: number, answers: number): number {
  return (named + 0.5) / (answers + 1);
}

/** One question on one side: how many of its answers name the business. */
export interface RepeatCount {
  yes: number;
  answers: number;
}

/**
 * How much the business's own repeat answers count against ANSWER_AGREEMENT, in
 * pairs of answers to the same question: with fewer pairs than this, the Quad
 * figure weighs more; a full 50 x 3 report (150 pairs) mostly speaks for itself.
 */
export const AGREEMENT_PRIOR_PAIRS = 50;

/**
 * This business's own agreement between repeat answers, from questions asked
 * more than once on a side (pairs within one check, so a real change between
 * checks doesn't count as noise). Each pair of answers to one question either
 * agrees or not; the share that disagree, against what a fresh coin flip at
 * `rate` would give, is 1 − agreement. It is pulled toward ANSWER_AGREEMENT by
 * AGREEMENT_PRIOR_PAIRS, so a check with no repeats just gets the Quad figure.
 */
export function estimateAgreement(questions: RepeatCount[], rate: number, prior = ANSWER_AGREEMENT, weight = AGREEMENT_PRIOR_PAIRS): number {
  const r = Math.min(Math.max(rate, 1e-9), 1 - 1e-9);
  const coin = 2 * r * (1 - r);
  let disagree = 0;
  let pairs = 0;
  for (const q of questions) {
    disagree += q.yes * (q.answers - q.yes);
    pairs += (q.answers * (q.answers - 1)) / 2;
  }
  const flip = (disagree + weight * coin * (1 - prior)) / (pairs + weight);
  return Math.min(0.95, Math.max(0.05, 1 - flip / coin));
}

export type Verdict = "likely_real" | "normal_variation";

export interface ChangeVerdict {
  verdict: Verdict;
  /** One line for the owner. */
  reason: string;
  /** Smallest rise / drop that is beyond normal variation for this comparison; null if none can be. */
  needed: { up: number | null; down: number | null };
  /** How often unchanged checks move this much or more in this direction (1 when nothing moved). */
  chance: number;
}

export function judgeChange(input: { questions: QuestionShape[]; before: number; after: number; rate: number; agreement?: number }): ChangeVerdict {
  const { questions, before, after, rate, agreement = ANSWER_AGREEMENT } = input;
  const n = questions.length;
  const noise = changeNoise(questions, rate, agreement);
  const d = after - before;
  let chance = 1;
  if (d > 0) chance = noise.dist.slice(n + d).reduce((s, p) => s + p, 0);
  if (d < 0) chance = noise.dist.slice(0, n + d + 1).reduce((s, p) => s + p, 0);
  const need = d > 0 ? noise.up : d < 0 ? noise.down : null;
  const real = d !== 0 && need !== null && Math.abs(d) >= need;
  const single = questions.some((q) => q.before === 1 || q.after === 1);
  const of = `${n} question${n === 1 ? "" : "s"}`;
  const moved = `${d > 0 ? "up" : "down"} ${Math.abs(d)} of ${n}`;
  let reason: string;
  if (d === 0) reason = `No change on these ${of}.`;
  else if (real) reason = `Likely real: ${moved}. Checks like this with nothing changed move that far ${pct(chance)} of the time.`;
  else if (need === null) reason = `Within normal variation: with ${of}${single ? " asked once" : ""}, no change is big enough to tell apart from chance.`;
  else reason = `Within normal variation: ${moved}. Real AI answers move this much with nothing changed; it takes ${need} or more ${d > 0 ? "up" : "down"} to stand out.`;
  return { verdict: real ? "likely_real" : "normal_variation", reason, needed: { up: noise.up, down: noise.down }, chance };
}

function pct(p: number): string {
  return p < 0.01 ? "under 1%" : `about ${Math.round(p * 100)}%`;
}

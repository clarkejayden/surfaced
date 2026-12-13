/**
 * Close the loop: compare two real checks of the same business, question by
 * question. Both sides are measured answers from Google AI Mode / ChatGPT, not
 * the simulator, so "You were named in 3 of 10 questions, now 5 of 10" is what
 * real AI said before and after the owner's change.
 *
 * A question counts as named when most of its answers on that side name the
 * business. Only questions asked in both checks are compared, so a quick
 * re-check (10 questions, 1 run) can be held against a full report (50 x 3).
 *
 * Real AI answers vary from run to run, so every result carries a verdict:
 * "likely_real" only when the change is bigger than unchanged checks of the same
 * shape reach 90% of the time (see recheck-noise.ts).
 */
import { estimateAgreement, judgeChange, namingRate, type QuestionShape, type RepeatCount, type Verdict } from "./recheck-noise.js";

export type { Verdict } from "./recheck-noise.js";

export interface AnswerLike {
  prompt_id: string;
  prompt: string;
  named_target: boolean;
  /** Places the answer named, in order (the owner included). */
  named: string[];
}

export interface QuestionChange {
  prompt_id: string;
  prompt: string;
  /** Who AI picked on the side where the owner wasn't named. */
  picked: string[];
}

export interface Recheck {
  /** Questions asked in both checks. */
  questions: number;
  before: number;
  after: number;
  /** Named now, not before. */
  gained: QuestionChange[];
  /** Named before, not now. */
  lost: QuestionChange[];
  /** Fewest answers per question on either side: 1 means single answers, which vary run to run. */
  min_answers: number;
  /** Is after − before beyond what real AI does on its own with nothing changed? */
  verdict: Verdict;
  /** One line saying why, for the owner. */
  reason: string;
  /** Smallest rise and drop that count as likely real for this comparison; null when none can. */
  needed: { up: number | null; down: number | null };
  /** How often unchanged checks of this shape move this far or further in this direction (1 when nothing moved). */
  chance: number;
  /** How alike this business's repeat answers to one question are (0-1), used for the noise: its own, pulled toward the measured average. */
  agreement: number;
}

interface Side {
  named: boolean;
  yes: number;
  answers: number;
  prompt: string;
  others: string[];
}

function byQuestion(answers: AnswerLike[], me: string): Map<string, Side> {
  const out = new Map<string, { yes: number; all: number; prompt: string; others: Map<string, number> }>();
  for (const a of answers) {
    const q = out.get(a.prompt_id) ?? { yes: 0, all: 0, prompt: a.prompt, others: new Map() };
    q.all++;
    if (a.named_target) q.yes++;
    for (const n of a.named) if (n !== me) q.others.set(n, (q.others.get(n) ?? 0) + 1);
    out.set(a.prompt_id, q);
  }
  return new Map(
    [...out].map(([id, q]) => [
      id,
      { named: q.yes * 2 > q.all, yes: q.yes, answers: q.all, prompt: q.prompt, others: [...q.others].sort((x, y) => y[1] - x[1]).map(([n]) => n) },
    ]),
  );
}

export function compareChecks(before: AnswerLike[], after: AnswerLike[], me: string): Recheck {
  const b = byQuestion(before, me);
  const a = byQuestion(after, me);
  const shared = [...b.keys()].filter((id) => a.has(id));
  const gained: QuestionChange[] = [];
  const lost: QuestionChange[] = [];
  let nb = 0;
  let na = 0;
  let min = Infinity;
  const shape: QuestionShape[] = [];
  for (const id of shared) {
    const x = b.get(id)!;
    const y = a.get(id)!;
    if (x.named) nb++;
    if (y.named) na++;
    min = Math.min(min, x.answers, y.answers);
    shape.push({ before: x.answers, after: y.answers });
    if (!x.named && y.named) gained.push({ prompt_id: id, prompt: y.prompt, picked: x.others.slice(0, 2) });
    if (x.named && !y.named) lost.push({ prompt_id: id, prompt: y.prompt, picked: y.others.slice(0, 2) });
  }
  // The business's usual naming rate is the before check's, over all its answers: that is the
  // baseline "nothing changed" is measured against, and it can't be inflated by a real change.
  const rate = namingRate(before.filter((x) => x.named_target).length, before.length);
  // How steady this business's answers are, from questions asked more than once within either check
  // (every question in the before check, the shared ones after): repeats on one side are pure noise.
  const repeats: RepeatCount[] = [...b.values(), ...shared.map((id) => a.get(id)!)].map((q) => ({ yes: q.yes, answers: q.answers }));
  const agreement = estimateAgreement(repeats, rate);
  const v = shared.length
    ? judgeChange({ questions: shape, before: nb, after: na, rate, agreement })
    : { verdict: "normal_variation" as const, reason: "No questions in common, so nothing to compare.", needed: { up: null, down: null }, chance: 1 };
  return {
    questions: shared.length,
    before: nb,
    after: na,
    gained,
    lost,
    min_answers: shared.length ? min : 0,
    verdict: v.verdict,
    reason: v.reason,
    needed: v.needed,
    chance: v.chance,
    agreement,
  };
}

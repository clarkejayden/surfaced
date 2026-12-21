/**
 * What the plan is allowed to claim. Shared by the build (plan.ts) and the
 * dashboard (plan-view.ts), so a plan file published before these rules is
 * held to them too.
 *
 *  - Only a fix with a predicted lift above zero is recommended.
 *  - Proof is only an answer that skipped you before the fix and names you
 *    after it.
 *  - The simulator's numbers are stated as a prediction only when its
 *    baseline roughly matches the real audit. For Pastis it doesn't yet: the
 *    frozen sources give the simulator Pastis's own website for every question
 *    (10/10), while real Google AI Mode cited it in 12 of 50 answers, and named
 *    Pastis in 0 of the 36 answers that didn't cite it. The simulator measures
 *    "if AI reads your page, does it pick you", not "will AI find you".
 */

/** How far apart the simulated and real mention rates can be before we stop quoting simulated numbers. */
export const CALIBRATION_TOLERANCE = 0.15;

export interface LiftLike {
  lift_points?: number;
}

export interface ExampleSide {
  named_target: boolean;
  named: string[];
}

export interface ExampleLike {
  prompt: string;
  before: ExampleSide;
  after: ExampleSide;
}

/** Fixes worth recommending: a measured lift above zero, best first (order kept). */
export function helpingFixes<F extends LiftLike>(fixes: F[]): F[] {
  return fixes.filter((f) => f.lift_points !== undefined && f.lift_points > 0);
}

/** Proof: answers that skipped the owner before the fix and name them after it. */
export function winningExamples<E extends ExampleLike>(examples: E[]): E[] {
  return examples.filter((e) => !e.before.named_target && e.after.named_target);
}

export interface Calibration {
  /** Mention rate in the simulator's unchanged baseline. */
  simulated: number;
  /** Mention rate in the real audit. */
  real: number;
  calibrated: boolean;
}

/** Whether the simulator's baseline is close enough to the real audit to quote its numbers. */
export function calibration(simulatedRate: number | null | undefined, realRate: number | null | undefined): Calibration | null {
  if (simulatedRate === null || simulatedRate === undefined || realRate === null || realRate === undefined) return null;
  return { simulated: simulatedRate, real: realRate, calibrated: Math.abs(simulatedRate - realRate) <= CALIBRATION_TOLERANCE };
}

/**
 * Questions the owner is recommended for in the real audit: a question counts
 * when most of its answers (across engines and runs) name them.
 */
/** @deprecated Only right on the full answer list, and the report keeps a sample: use coverage(). */
export function questionTally(answers: Array<{ prompt_id: string; named_target: boolean }>): { named: number; of: number } {
  const by = new Map<string, { yes: number; all: number }>();
  for (const a of answers) {
    const q = by.get(a.prompt_id) ?? { yes: 0, all: 0 };
    q.all++;
    if (a.named_target) q.yes++;
    by.set(a.prompt_id, q);
  }
  let named = 0;
  for (const q of by.values()) if (q.yes * 2 > q.all) named++;
  return { named, of: by.size };
}

/**
 * The one score a report shows, from every answer AI gave (all runs, all engines),
 * never from the handful of example answers on screen:
 * - share: answers naming you out of answers that came back (the ring);
 * - inQuestions: questions where any answer named you (the headline);
 * - missing: answers asked for that didn't come back (errors), so a smaller "of" is explained.
 */
export function coverage(d: {
  visibility: { mention: { count: number; of: number }; prompts: number; runs_per_prompt: number; engines: unknown[] };
  prompts: Array<{ target: { count: number } }>;
}) {
  const { count, of } = d.visibility.mention;
  const expected = d.visibility.prompts * d.visibility.runs_per_prompt * d.visibility.engines.length;
  return {
    named: count,
    answers: of,
    share: of ? count / of : 0,
    questions: d.prompts.length,
    inQuestions: d.prompts.filter((p) => p.target.count > 0).length,
    missing: Math.max(0, expected - of),
  };
}

/** How a share of answers reads to an owner. Answers vary run to run, so a half is already strong. */
export function grade(share: number): { word: string; tone: "good" | "mid" | "low" } {
  if (share >= 0.5) return { word: "Strong", tone: "good" };
  if (share >= 0.2) return { word: "Mixed", tone: "mid" };
  return { word: "Weak", tone: "low" };
}

/** Business ids as shown to an owner: "osteria_57" -> "Osteria 57". */
export const displayName = (id: string) => id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** "A", "A and B", "A, B and C". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** One proof example as a sentence an owner can read. */
export function proofStory(e: ExampleLike, fixTitle: string, target: string): string {
  const picked = e.before.named.filter((n) => n !== target).slice(0, 2).map(displayName);
  const before = picked.length ? `Today AI skipped you for “${e.prompt}” and picked ${joinNames(picked)}.` : `Today AI skipped you for “${e.prompt}”.`;
  return `${before} With “${fixTitle}”, it picks you.`;
}

/**
 * Fact checks during a live check: ask AI the questions guests ask about the
 * business itself ("What time does Pastis close on Friday?") and score each
 * answer against the owner's confirmed facts the moment it comes back, so a
 * wrong fact shows up in the feed while the rest of the check is still running.
 *
 * Only businesses with a confirmed fact sheet are checked (src/plan/inputs.ts).
 * Everyone else gets no fact verdicts: we never grade AI against facts nobody
 * has confirmed.
 */
import questionsFile from "../../prompts/accuracy_questions.json" with { type: "json" };
import { confirmFactSheet, type FactSheet, type FactSheetDraft } from "../accuracy/factsheet.js";
import { labelAnswer, renderQuestion, type AccuracyQuestion, type AccuracyResult } from "../accuracy/score.js";
import { askEngine, type AreaSpec } from "../engines/index.js";
import { PLAN_INPUTS } from "../plan/inputs.js";
import type { EngineId } from "../shared/types.js";
import { mapPool } from "../util/async.js";
import type { Activity } from "./activity.js";
import { LABEL_TEXT } from "./twob.js";

/** What each question checks, in the owner's words. */
export const QUESTION_LABELS: Record<string, string> = {
  address: "Address",
  phone: "Phone number",
  hours_close_fri: "Friday closing time",
  hours_open_mon: "Monday hours",
  price: "Typical main course price",
  reservations: "Reservations",
  vegetarian: "Vegetarian options",
  accessibility: "Wheelchair access",
};

export interface ConfirmedFacts {
  draft: FactSheetDraft;
  sheet: FactSheet;
  unverified: Set<string>;
}

/** The owner's confirmed facts, when we hold them for this business. */
export function confirmedFactsFor(businessId: string): ConfirmedFacts | undefined {
  const inputs = PLAN_INPUTS[businessId];
  if (!inputs) return undefined;
  const draft = inputs.data.draft as FactSheetDraft;
  return { draft, sheet: confirmFactSheet(draft, inputs.corrections), unverified: new Set(inputs.unverified) };
}

/** The fact questions we score: every question tied to a fact (not the identity probe). */
export function factQuestions(): AccuracyQuestion[] {
  return (questionsFile as { questions: AccuracyQuestion[] }).questions.filter((q) => q.fact !== null && q.id in QUESTION_LABELS);
}

/** One scored answer as a feed event. */
export function factActivity(q: AccuracyQuestion, question: string, r: AccuracyResult): Activity {
  return {
    kind: "fact",
    question_id: q.id,
    fact: QUESTION_LABELS[q.id] ?? q.id,
    question,
    engine: r.engine,
    label: r.label,
    label_text: LABEL_TEXT[r.label],
    said: r.extracted,
    truth: r.expected,
  };
}

/** Ask each fact question once and report every scored answer as it lands. */
export async function checkFacts(opts: {
  facts: ConfirmedFacts;
  engine: EngineId;
  area: AreaSpec;
  onResult: (q: AccuracyQuestion, question: string, r: AccuracyResult) => void;
  concurrency?: number;
}): Promise<AccuracyResult[]> {
  const out: AccuracyResult[] = [];
  await mapPool(factQuestions(), opts.concurrency ?? 4, async (q) => {
    const question = renderQuestion(q, opts.facts.sheet);
    let result: AccuracyResult | null;
    try {
      // Run 100+ keeps these answers apart from the visibility audit's cached runs.
      const a = await askEngine(opts.engine, question, opts.area, 100);
      result = labelAnswer(q, opts.facts.sheet, { question_id: q.id, engine: opts.engine, run: 0, raw_text: a.text, status: a.text.trim() ? "ok" : "no_answer" });
    } catch {
      result = labelAnswer(q, opts.facts.sheet, { question_id: q.id, engine: opts.engine, run: 0, raw_text: "", status: "error" });
    }
    if (!result) return;
    out.push(result);
    opts.onResult(q, question, result);
  });
  return out;
}

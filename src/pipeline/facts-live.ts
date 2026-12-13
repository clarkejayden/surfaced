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
import onlineQuestionsFile from "../../prompts/accuracy_questions_online_service.json" with { type: "json" };
import quadFile from "../../eval/businesses/quad/business.json" with { type: "json" };
import {
  confirmFactSheet,
  draftFactSheet,
  type BusinessInfo,
  type BusinessType,
  type FactSheet,
  type FactSheetDraft,
  type FactSourceReading,
} from "../accuracy/factsheet.js";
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
  // Online services (Quad)
  website: "Website",
  official: "Official status",
  free: "Price (free or paid)",
  signup: "How to sign up",
  deadlines: "Application deadlines",
  events: "Event listings",
  mobile_app: "Mobile app",
  contact: "Contact email",
};

export interface ConfirmedFacts {
  draft: FactSheetDraft;
  sheet: FactSheet;
  unverified: Set<string>;
  /** The owner confirmed these in Surfaced (not built in). */
  by_owner?: boolean;
}

interface FactFile {
  business: BusinessInfo;
  readings: FactSourceReading[];
  corrections?: Record<string, unknown>;
  unverified?: string[];
}

/**
 * Confirmed facts for businesses with no frozen simulator set yet (so not in
 * PLAN_INPUTS). Quad: eval/businesses/quad/business.json, confirmed by the team.
 */
const LIVE_FACTS: Record<string, FactFile> = { quad: quadFile as unknown as FactFile };

/** The owner's confirmed facts, when we hold them for this business. */
export function confirmedFactsFor(businessId: string): ConfirmedFacts | undefined {
  const live = LIVE_FACTS[businessId];
  if (live) {
    const draft = draftFactSheet(live.business, live.readings);
    return { draft, sheet: confirmFactSheet(draft, live.corrections as never), unverified: new Set(live.unverified ?? []) };
  }
  const inputs = PLAN_INPUTS[businessId];
  if (!inputs) return undefined;
  const draft = inputs.data.draft as FactSheetDraft;
  return { draft, sheet: confirmFactSheet(draft, inputs.corrections), unverified: new Set(inputs.unverified) };
}

/**
 * Facts to grade AI against: built-in ones (above), else the ones the owner
 * confirmed on the dashboard (src/accuracy/facts-store.ts).
 */
export async function factsFor(businessId: string): Promise<ConfirmedFacts | undefined> {
  const builtIn = confirmedFactsFor(businessId);
  if (builtIn) return builtIn;
  const { getConfirmedFacts } = await import("../accuracy/facts-store.js");
  const stored = await getConfirmedFacts(businessId).catch(() => null);
  return stored ? { draft: stored.draft, sheet: stored.sheet, unverified: new Set(), by_owner: true } : undefined;
}

/** The fact questions we score: every question tied to a fact (not the identity probe). */
export function factQuestions(type: BusinessType = "restaurant_bar"): AccuracyQuestion[] {
  const file = type === "online_service" ? onlineQuestionsFile : questionsFile;
  return (file as { questions: AccuracyQuestion[] }).questions.filter((q) => q.fact !== null && q.id in QUESTION_LABELS);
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
  await mapPool(factQuestions(opts.facts.sheet.type), opts.concurrency ?? 4, async (q) => {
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

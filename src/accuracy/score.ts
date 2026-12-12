/**
 * Accuracy scoring (2b). Asks nothing itself: it takes engine answers to the
 * questions in prompts/accuracy_questions.json, extracts a typed value, compares
 * it with the confirmed fact sheet, and labels it. Scored separately from
 * visibility and never mixed into the headline mention rate.
 *
 * Labels: correct, wrong, outdated, conflated, missing_or_hedged.
 * "outdated" and "conflated" need evidence from paragraph tracing (the traced
 * paragraph must contain the same wrong value); without it the label is "wrong".
 */
import { readFile } from "node:fs/promises";
import type { AccuracyLabel, AnswerStatus, EngineId } from "../shared/types.js";
import {
  assertConfirmed,
  normalizeDomain,
  toMinutes,
  type BusinessType,
  type FactSheet,
  type OnlineServiceFactSheet,
  type RestaurantFactSheet,
} from "./factsheet.js";
import {
  extractAddress,
  extractBoolean,
  extractCloseTime,
  extractDomains,
  extractEmail,
  extractFree,
  extractMobileApp,
  extractOfficial,
  extractSignup,
  extractOpenOrClosed,
  extractPhone,
  extractPriceRange,
  extractReservations,
  isHedged,
  rangesOverlap,
  sameAddress,
} from "./extract.js";

export type QuestionType =
  | "identity"
  | "address"
  | "phone"
  | "time"
  | "open_or_closed_with_hours"
  | "price_range"
  | "boolean_with_channel"
  | "boolean"
  | "domain"
  | "channels"
  | "email";

export interface AccuracyQuestion {
  id: string;
  fact: string | null;
  type: QuestionType;
  template: string;
}

const QUESTIONS_PATHS: Record<BusinessType, URL> = {
  restaurant_bar: new URL("../../prompts/accuracy_questions.json", import.meta.url),
  online_service: new URL("../../prompts/accuracy_questions_online_service.json", import.meta.url),
};

export async function loadAccuracyQuestions(type: BusinessType = "restaurant_bar"): Promise<AccuracyQuestion[]> {
  const data = JSON.parse(await readFile(QUESTIONS_PATHS[type], "utf8")) as { questions: AccuracyQuestion[] };
  return data.questions;
}

/** Fill {name}, {area_name}, and for online services {descriptor} and {affiliation}. */
export function renderQuestion(q: AccuracyQuestion, sheet: FactSheet): string {
  let t = q.template.replaceAll("{name}", sheet.name).replaceAll("{area_name}", sheet.area_name);
  if (sheet.type === "online_service") {
    t = t.replaceAll("{descriptor}", sheet.descriptor).replaceAll("{affiliation}", sheet.affiliation);
  }
  return t;
}

/** One engine answer to one accuracy question. */
export interface AccuracyAnswer {
  question_id: string;
  engine: EngineId;
  run: number;
  raw_text: string;
  status: AnswerStatus;
  cited_urls?: string[];
}

/**
 * Evidence from paragraph tracing (workstream 1) for an answer that looks wrong.
 * `paragraph` is the traced source text; the label only applies when the same
 * wrong value can be extracted from it.
 */
export type TraceEvidence =
  | { kind: "outdated"; source_url: string; paragraph: string; dated?: string }
  | { kind: "conflated"; source_url: string; paragraph: string; other_entity: string };

export interface AccuracyResult {
  question_id: string;
  engine: EngineId;
  run: number;
  label: AccuracyLabel;
  /** Human-readable extracted and expected values for the dashboard. */
  extracted: string | null;
  expected: string;
  evidence?: TraceEvidence;
  /** Set when the answer could not be scored (status error or no_answer). */
  skipped?: AnswerStatus;
}

type Extracted = { value: unknown; shown: string } | null;
type Checker = {
  extract: (text: string) => Extracted;
  matches: (value: unknown) => boolean;
  /** Compare two extracted values, for checking evidence paragraphs. */
  same: (a: unknown, b: unknown) => boolean;
  expected: string;
};

const fmtMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Builds the extractor and comparison for one question against one fact sheet. */
export function checkerFor(q: AccuracyQuestion, sheet: FactSheet): Checker | null {
  return sheet.type === "restaurant_bar" ? restaurantChecker(q, sheet) : onlineChecker(q, sheet);
}

function onlineChecker(q: AccuracyQuestion, sheet: OnlineServiceFactSheet): Checker | null {
  const f = sheet.facts;
  const bool = (extract: (t: string) => boolean | null, want: boolean): Checker => ({
    extract: (t) => {
      const b = extract(t);
      return b === null ? null : { value: b, shown: b ? "yes" : "no" };
    },
    matches: (v) => v === want,
    same: eq,
    expected: want ? "yes" : "no",
  });
  switch (q.id) {
    case "website": {
      const want = normalizeDomain(f.website);
      return {
        extract: (t) => {
          const ds = extractDomains(t);
          return ds.length ? { value: ds, shown: ds.includes(want) ? want : ds[0]! } : null;
        },
        matches: (v) => (v as string[]).includes(want),
        same: (a, b) => (a as string[]).some((d) => (b as string[]).includes(d)),
        expected: want,
      };
    }
    case "official":
      return bool(extractOfficial, f.official);
    case "free":
      return bool(extractFree, f.free);
    case "signup":
      return {
        extract: (t) => {
          const cs = extractSignup(t);
          return cs.length ? { value: cs, shown: cs.join(", ") } : null;
        },
        matches: (v) => (v as string[]).every((c) => (f.signup.channels as string[]).includes(c)),
        same: (a, b) => (a as string[]).some((c) => (b as string[]).includes(c)),
        expected: f.signup.channels.join(", "),
      };
    case "deadlines":
      return bool((t) => extractBoolean(t, /deadline|timeline|application|due date/i), f.lists_deadlines);
    case "events":
      return bool((t) => extractBoolean(t, /\bevents?\b/i), f.lists_events);
    case "mobile_app":
      return bool(extractMobileApp, f.mobile_app);
    case "contact": {
      const want = f.contact_email.trim().toLowerCase();
      return {
        extract: (t) => {
          const e = extractEmail(t);
          return e ? { value: e, shown: e } : null;
        },
        matches: (v) => v === want,
        same: eq,
        expected: want,
      };
    }
    default:
      return null;
  }
}

function restaurantChecker(q: AccuracyQuestion, sheet: RestaurantFactSheet): Checker | null {
  const f = sheet.facts;
  switch (q.id) {
    case "address":
      return {
        extract: (t) => {
          const a = extractAddress(t);
          return a ? { value: a, shown: `${a.number} ${a.street}` } : null;
        },
        matches: (v) => sameAddress(v as never, f.address),
        same: (a, b) => sameAddress(a as never, b as never),
        expected: `${f.address.number} ${f.address.street}`,
      };
    case "phone": {
      const want = f.phone.replace(/\D/g, "").slice(-10);
      return {
        extract: (t) => {
          const p = extractPhone(t);
          return p ? { value: p, shown: p } : null;
        },
        matches: (v) => v === want,
        same: eq,
        expected: want,
      };
    }
    case "hours_close_fri": {
      const fri = f.hours.fri;
      const want = fri.closed ? null : toMinutes(fri.close) % 1440;
      return {
        extract: (t) => {
          if (/\bclosed (?:on )?fridays?\b/i.test(t)) return { value: "closed", shown: "closed" };
          const m = extractCloseTime(t);
          return m === null ? null : { value: m, shown: fmtMin(m) };
        },
        matches: (v) => (want === null ? v === "closed" : v === want),
        same: eq,
        expected: fri.closed ? "closed" : fri.close,
      };
    }
    case "hours_open_mon": {
      const mon = f.hours.mon;
      return {
        extract: (t) => {
          const v = extractOpenOrClosed(t, "monday");
          if (!v) return null;
          if (v.closed) return { value: v, shown: "closed" };
          const open = v.open === null ? "?" : fmtMin(v.open);
          const close = v.close === null ? "?" : fmtMin(v.close);
          return { value: v, shown: `open ${open}-${close}` };
        },
        matches: (v) => {
          const x = v as ReturnType<typeof extractOpenOrClosed> & object;
          if (mon.closed) return x.closed;
          if (x.closed) return false;
          // Open/closed must match; if open, both times must match (unstated times fail).
          return x.open === toMinutes(mon.open) % 1440 && x.close === toMinutes(mon.close) % 1440;
        },
        same: eq,
        expected: mon.closed ? "closed" : `open ${mon.open}-${mon.close}`,
      };
    }
    case "price":
      return {
        extract: (t) => {
          const r = extractPriceRange(t, f.price.bands);
          return r ? { value: r, shown: `$${r[0]}-$${r[1]}` } : null;
        },
        matches: (v) => rangesOverlap(v as [number, number], f.price.typical_main_usd),
        same: (a, b) => rangesOverlap(a as [number, number], b as [number, number]),
        expected: `$${f.price.typical_main_usd[0]}-$${f.price.typical_main_usd[1]}`,
      };
    case "reservations":
      return {
        extract: (t) => {
          const r = extractReservations(t);
          if (r.accepts === null) return null;
          return { value: r, shown: r.accepts ? `yes (${r.channels.join(", ") || "no channel named"})` : "no" };
        },
        matches: (v) => {
          const r = v as ReturnType<typeof extractReservations>;
          if (r.accepts !== f.reservations.accepts) return false;
          if (!r.accepts) return true;
          // Naming no channel is still a correct yes. If channels are named, at least one
          // must be on the sheet: "Resy, or call them" is right when the sheet says Resy,
          // but "book on OpenTable" alone is wrong.
          return !r.channels.length || r.channels.some((c) => f.reservations.channels.includes(c));
        },
        same: (a, b) => (a as { accepts: unknown }).accepts === (b as { accepts: unknown }).accepts,
        expected: f.reservations.accepts ? `yes (${f.reservations.channels.join(", ")})` : "no",
      };
    case "vegetarian":
      return boolChecker(f.menu.vegetarian_options, /vegetarian|vegan|meat-?free|plant/i);
    case "accessibility":
      return boolChecker(f.accessibility.wheelchair, /wheelchair|accessib|ada|step-free|ramp/i);
    default:
      return null; // identity and unknown questions are not scored here
  }
}

function boolChecker(want: boolean, topic: RegExp): Checker {
  return {
    extract: (t) => {
      const b = extractBoolean(t, topic);
      return b === null ? null : { value: b, shown: b ? "yes" : "no" };
    },
    matches: (v) => v === want,
    same: eq,
    expected: want ? "yes" : "no",
  };
}

/** Label one answer. Pass evidence only for answers that paragraph tracing explained. */
export function labelAnswer(
  q: AccuracyQuestion,
  sheet: FactSheet,
  answer: AccuracyAnswer,
  evidence?: TraceEvidence,
): AccuracyResult | null {
  assertConfirmed(sheet);
  const c = checkerFor(q, sheet);
  if (!c) return null;
  const base = { question_id: q.id, engine: answer.engine, run: answer.run, expected: c.expected };
  if (answer.status !== "ok") return { ...base, label: "missing_or_hedged", extracted: null, skipped: answer.status };

  const got = c.extract(answer.raw_text);
  if (!got) return { ...base, label: "missing_or_hedged", extracted: null };
  // A value buried under "I'm not sure, please check" still counts as given; hedging only
  // decides the label when no value was extracted.
  if (c.matches(got.value)) return { ...base, label: "correct", extracted: got.shown };

  if (evidence) {
    const traced = c.extract(evidence.paragraph);
    if (traced && c.same(traced.value, got.value)) {
      return { ...base, label: evidence.kind, extracted: got.shown, evidence };
    }
  }
  return { ...base, label: "wrong", extracted: got.shown };
}

export interface FactSummary {
  question_id: string;
  /** The most common label across runs and engines; ties go to the worse label. */
  label: AccuracyLabel;
  counts: Partial<Record<AccuracyLabel, number>>;
  scored: number;
}

export interface AccuracyReport {
  facts: FactSummary[];
  correct: number;
  measured: number;
  /** e.g. "6 of 8 facts correct". */
  headline_text: string;
  results: AccuracyResult[];
}

/** Worst first, for tie-breaks: a fact that is wrong half the time is reported as wrong. */
const SEVERITY: AccuracyLabel[] = ["conflated", "outdated", "wrong", "missing_or_hedged", "correct"];

export function summarizeAccuracy(results: AccuracyResult[]): AccuracyReport {
  const byQ = new Map<string, AccuracyResult[]>();
  for (const r of results) {
    if (r.skipped) continue; // errors are not measurements
    byQ.set(r.question_id, [...(byQ.get(r.question_id) ?? []), r]);
  }
  const facts: FactSummary[] = [];
  for (const [question_id, rs] of byQ) {
    const counts: Partial<Record<AccuracyLabel, number>> = {};
    for (const r of rs) counts[r.label] = (counts[r.label] ?? 0) + 1;
    const max = Math.max(...Object.values(counts));
    const label = SEVERITY.find((l) => counts[l] === max)!;
    facts.push({ question_id, label, counts, scored: rs.length });
  }
  const correct = facts.filter((f) => f.label === "correct").length;
  const measured = facts.length;
  const headline_text = measured === 0 ? "Not measured: no answers were scored" : `${correct} of ${measured} facts correct`;
  return { facts, correct, measured, headline_text, results };
}

export { isHedged };

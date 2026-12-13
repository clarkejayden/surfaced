/**
 * 2b → dashboard: turns 2b's fact sheet, accuracy report and fixes into the
 * optional `facts`, `accuracy`, `fixes` and `simulation` sections of
 * `DashboardData`. Read-only over 2b's types; the dashboard shape stays Kian's.
 */
import {
  DAYS,
  dayName,
  factKeysFor,
  formatAddress,
  formatHours,
  normalizeDomain,
  type DayHours,
  type FactSheet,
  type FactSheetDraft,
  type FactSourceKind,
} from "../accuracy/factsheet.js";
import type { AccuracyReport, AccuracyResult } from "../accuracy/score.js";
import type { TournamentResult } from "../fixes/lift.js";
import { STRATEGIES, faqBlock, leadSentence, restaurantFaqEntries, type FixPackage, type StrategyId } from "../fixes/strategies.js";
import type { AccuracyLabel } from "../shared/types.js";
import type { DashboardData, FactView, FixView } from "./dashboard.js";

export const FACT_LABELS: Record<string, string> = {
  address: "Address",
  phone: "Phone",
  hours: "Hours",
  price: "Typical main",
  reservations: "Reservations",
  menu: "Vegetarian options",
  accessibility: "Wheelchair access",
  website: "Website",
  official: "Official university service",
  free: "Free to use",
  signup: "Sign up with",
  lists_deadlines: "Shows application deadlines",
  lists_events: "Lists events",
  mobile_app: "Mobile app",
  contact_email: "Contact",
};

const SOURCE_LABELS: Partial<Record<FactSourceKind, string>> = {
  own_site: "Your website",
  google_business_profile: "Google",
  yelp: "Yelp",
  app_store: "App store",
};

export const LABEL_TEXT: Record<AccuracyLabel, string> = {
  correct: "Correct",
  wrong: "Wrong",
  outdated: "Out of date",
  conflated: "Mixed up with another place",
  missing_or_hedged: "Not sure",
};

const yesNo = (b: unknown) => (b ? "Yes" : "No");

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** "Mon–Thu 8am to 11pm · Fri 8am to midnight · ..." with equal neighbouring days grouped. */
export function formatWeek(hours: Partial<Record<string, DayHours>>): string {
  const groups: Array<{ from: string; to: string; text: string }> = [];
  for (const d of DAYS) {
    const h = hours[d];
    if (!h) continue;
    const text = formatHours(h);
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.to = d;
    else groups.push({ from: d, to: d, text });
  }
  const short = (d: string) => dayName(d as (typeof DAYS)[number]).slice(0, 3);
  return groups.map((g) => `${g.from === g.to ? short(g.from) : `${short(g.from)}–${short(g.to)}`} ${g.text}`).join(" · ");
}

/** One fact value in plain words. */
export function formatFact(key: string, value: unknown): string {
  if (value === undefined || value === null) return "–";
  const v = value as Record<string, unknown>;
  switch (key) {
    case "address":
      return formatAddress(value as never);
    case "phone": {
      const d = String(value).replace(/\D/g, "").slice(-10);
      return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(value);
    }
    case "hours":
      return formatWeek(value as Record<string, DayHours>);
    case "price": {
      const [lo, hi] = (v.typical_main_usd as [number, number]) ?? [];
      return lo !== undefined ? `$${lo} – $${hi}` : "–";
    }
    case "reservations": {
      const r = value as { accepts: boolean; channels: string[] };
      if (!r.accepts) return "No";
      const names = r.channels.map((c) => ({ resy: "Resy", opentable: "OpenTable", tock: "Tock", sevenrooms: "SevenRooms", phone: "phone", website: "website" })[c] ?? c);
      return names.length ? `Yes, on ${names.join(" or ")}` : "Yes";
    }
    case "menu":
      return yesNo(v.vegetarian_options);
    case "accessibility":
      return yesNo(v.wheelchair);
    case "website":
      return normalizeDomain(String(value));
    case "signup":
      return ((v.channels as string[]) ?? []).join(", ");
    default:
      return typeof value === "boolean" ? yesNo(value) : String(value);
  }
}

/** The facts to confirm, with every source's reading and a flag where sources disagree. */
export function factViews(draft: FactSheetDraft, sheet: FactSheet, unverified: Set<string> = new Set()): FactView[] {
  const facts = sheet.facts as unknown as Record<string, unknown>;
  return factKeysFor(sheet.type).map((key) => {
    const f = draft.fields[key];
    const readings = f?.readings ?? [];
    return {
      key,
      label: FACT_LABELS[key] ?? key,
      value: formatFact(key, facts[key]) + (unverified.has(key) ? " (not confirmed yet)" : ""),
      sources: readings.map((r) => ({ source: SOURCE_LABELS[r.source] ?? hostOf(r.url), value: formatFact(key, r.value), url: r.url })),
      disagree: Boolean(f?.disagreement),
    };
  });
}

/** One row per fact: its most common label, shown with an answer that got that label. */
export function accuracyView(report: AccuracyReport): NonNullable<DashboardData["accuracy"]> {
  const items = report.facts.map((fact) => {
    const r = report.results.find((x: AccuracyResult) => x.question_id === fact.question_id && x.label === fact.label && !x.skipped)!;
    return {
      question_id: fact.question_id,
      label: fact.label,
      label_text: LABEL_TEXT[fact.label],
      said: r.extracted,
      truth: r.expected,
      ...(r.evidence ? { evidence: { url: r.evidence.source_url, paragraph: r.evidence.paragraph } } : {}),
    };
  });
  // Problems first, so the table leads with what to fix.
  items.sort((a, b) => Number(a.label === "correct") - Number(b.label === "correct"));
  return { headline_text: report.headline_text, correct: report.correct, measured: report.measured, items };
}

const FIX_TITLES: Record<StrategyId, string> = {
  answer_first_faq: "Answer customers' questions on your website",
  structured_data: "Add structured data to your website",
  content_improvement: "Fill the gaps in your description",
  authoritative_tone: "Rewrite your description in a clear, factual voice",
};

/**
 * Paste-ready fixes, and the simulator's before-and-after for the winner when a
 * tournament was run. Untested fixes carry no lift: the dashboard shows none.
 */
export function fixViews(packages: FixPackage[], sheet: FactSheet, tournament?: TournamentResult): Pick<DashboardData, "fixes" | "simulation"> {
  // The template fixes add a block to the owner's page, so show just that block;
  // the rewrites replace a description, so show the whole new text.
  const view = (p: FixPackage): Pick<FixView, "where" | "text"> =>
    p.strategy === "structured_data" && p.json_ld_tag
      ? { where: "Your website: paste into the <head> of your homepage.", text: p.json_ld_tag }
      : p.strategy === "answer_first_faq"
        ? { where: "Your website: add near the top of your homepage, under the title.", text: `${leadSentence(sheet)}\n\n${faqBlock(sheet)}` }
        : { where: p.where, text: p.paste_text };
  const fixes: FixView[] = packages.map((p) => ({
    id: `${p.strategy}:${p.target}`,
    title: FIX_TITLES[p.strategy],
    why: STRATEGIES[p.strategy].description,
    ...view(p),
  }));
  const h = tournament?.heldout;
  const winner = tournament?.winner && fixes.find((f) => f.id.startsWith(`${tournament.winner!.id}:`) || f.id === tournament.winner!.id);
  if (!h || !winner || h.lift_points === null) return { fixes };
  winner.lift_points = Math.round(h.lift_points);
  if (h.range95) winner.range = [Math.round(h.range95[0]), Math.round(h.range95[1])];
  winner.real = tournament!.verdict?.real ?? false;
  fixes.sort((a, b) => Number(b === winner) - Number(a === winner));
  return {
    fixes,
    simulation: {
      before: { count: h.before.count, of: h.before.of, rate: h.before.rate },
      after: { count: h.after.count, of: h.after.of, rate: h.after.rate },
      fix_id: winner.id,
      lift_points: winner.lift_points,
      range: winner.range ?? [winner.lift_points, winner.lift_points],
      held_out_prompts: new Set(h.prompt_ids).size,
      real: winner.real,
    },
  };
}

/** Use 2b's answer-first copy to address the fact checks that actually came back wrong or incomplete. */
export function confirmedHomepageFixes(sheet: FactSheet, accuracy?: DashboardData["accuracy"]): FixView[] | undefined {
  if (sheet.type !== "restaurant_bar") return undefined;
  const { address, hours, friday, reservations, price, vegetarian, accessibility } = restaurantFaqEntries(sheet);
  const entries = new Map(Object.entries({
    address, phone: address, hours_open_mon: hours, hours_close_fri: friday,
    reservations, price, vegetarian, accessibility,
  }));
  const fixes: FixView[] = [];
  const used = new Set<string>();
  const findings = (accuracy?.items ?? []).filter(item => item.label !== "correct");
  findings.sort((a, b) => Number(a.label === "missing_or_hedged") - Number(b.label === "missing_or_hedged"));
  for (const finding of findings) {
    const entry = entries.get(finding.question_id);
    if (!entry || used.has(entry.topic)) continue;
    used.add(entry.topic);
    fixes.push({
      id: `confirmed-faq:${finding.question_id}`,
      title: `Clarify ${entry.topic} on your homepage`,
      why: `The audit flagged this answer as ${finding.label_text.toLowerCase()}. This wording uses the details you confirmed.`,
      where: "Homepage FAQ",
      text: entry.text,
    });
    if (fixes.length === 2) break;
  }
  fixes.push({
    id: "confirmed-faq:complete",
    title: "Add a customer FAQ to your homepage",
    why: "Put your confirmed details in one place so customers can find direct answers.",
    where: "Homepage FAQ",
    text: `${leadSentence(sheet)}\n\n${faqBlock(sheet)}`,
  });
  return fixes;
}

export interface TwoBInput {
  draft: FactSheetDraft;
  sheet: FactSheet;
  unverified?: Set<string>;
  accuracy?: AccuracyReport;
  packages?: FixPackage[];
  tournament?: TournamentResult;
}

/** Fill the 2b sections of a dashboard; sections with no 2b input are left as they were. */
export function attach2b(data: DashboardData, input: TwoBInput): DashboardData {
  const out: DashboardData = { ...data, facts: factViews(input.draft, input.sheet, input.unverified) };
  if (input.accuracy && input.accuracy.measured > 0) out.accuracy = accuracyView(input.accuracy);
  if (input.packages?.length) Object.assign(out, fixViews(input.packages, input.sheet, input.tournament));
  return out;
}

/**
 * Fact-check for rewrites (2b). Every rewrite is checked against the confirmed
 * fact sheet and the original page before it is tested, so no lift can come
 * from invented claims. Unsupported sentences are removed, not fixed.
 *
 * A claim is supported when its value appears in the fact sheet or in the
 * original text of the page being rewritten:
 * - times, prices, phone numbers, other numbers: value must appear there
 * - percentages and statistics: must appear verbatim in the original (LIVE-GEO
 *   flagged every rewrite that added statistics)
 * - quotes: must appear verbatim in the original (no made-up reviews)
 * - awards and rankings ("award-winning", "Michelin", "#1", "best in NYC") and
 *   superlatives ("best", "finest", "the only", "the first"): the phrase must
 *   appear in the original
 * - online services that are not official: any sentence calling the service
 *   "official" (an easy, harmful conflation with the university's own portal)
 * - online services without a mobile app: any sentence offering one (iOS,
 *   Android, App Store, Google Play, "download the app"), even when the
 *   original page says it: the fact sheet wins over a stale page
 * - email addresses: must be on the fact sheet or in the original
 * Fenced code blocks (the JSON-LD we generate from the fact sheet) are skipped.
 */
import { DAYS, formatAddress, formatHours, type FactSheet } from "../accuracy/factsheet.js";

export interface RemovedClaim {
  sentence: string;
  reasons: string[];
}

export interface FactCheckResult {
  text: string;
  removed: RemovedClaim[];
}

const TIME_RE = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b|\b(midnight|noon)\b/gi;
const PRICE_RE = /\$\s?(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)/g;
const PERCENT_RE = /\b\d+(?:\.\d+)?\s?(?:%|percent\b)/gi;
const PHONE_RE = /(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/g;
const QUOTE_RE = /[“"]([^”"]{12,})[”"]/g;
const NUMBER_RE = /\b\d+(?:[.,]\d+)?\b/g;
const PRAISE_RE =
  /\b(?:award[- ]winning|michelin(?:[- ]starred)?|james beard|zagat|top[- ]rated|highest[- ]rated|best[- ]rated|world[- ]famous|voted|#\s?1|number one|no\.\s?1|best (?:\w+ ){0,3}in (?:nyc|new york|manhattan|the city|town|the neighborhood|the meatpacking district)|rated \d(?:\.\d)? stars?)/gi;

/** Superlatives and uniqueness claims with no number in them ("best onion soup anywhere", "the only French bistro"). */
const SUPERLATIVE_RE = /\b(?:best|finest|greatest|unrivall?ed|unmatched|unbeatable|unparalleled|the only|the first)\b/gi;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

const APP_CLAIM_RE = /\b(?:ios|android|iphone|app store|google play|play store|mobile app|download (?:the |our )?(?:app|quad))\b/i;
const NO_APP_RE = /\b(?:no|not|isn't|without|coming soon|not yet|doesn't have|does not have)\b[^.]*\b(?:app|ios|android)\b|\b(?:app|ios|android)\b[^.]*\b(?:not (?:yet )?available|coming soon)\b/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

function minutes(m: RegExpMatchArray): number {
  if (m[4]) return m[4].toLowerCase() === "midnight" ? 0 : 720;
  let h = Number(m[1]) % 12;
  if (m[3]!.toLowerCase() === "p") h += 12;
  return h * 60 + Number(m[2] ?? 0);
}

/** Everything the fact sheet says, rendered as text, so plain "appears in" checks work. */
export function factSheetText(sheet: FactSheet): string {
  if (sheet.type === "online_service") {
    const f = sheet.facts;
    return [sheet.name, ...sheet.aliases, sheet.area_name, sheet.descriptor, sheet.description, sheet.affiliation, f.website, f.contact_email].join("\n");
  }
  const f = sheet.facts;
  const hours = DAYS.map((d) => `${d}: ${formatHours(f.hours[d])}`).join("\n");
  return [
    sheet.name,
    ...sheet.aliases,
    sheet.area_name,
    sheet.cuisine ?? "",
    formatAddress(f.address),
    f.phone,
    hours,
    `$${f.price.typical_main_usd[0]} $${f.price.typical_main_usd[1]}`,
  ].join("\n");
}

function supportSets(sources: string) {
  const times = new Set([...sources.matchAll(TIME_RE)].map(minutes));
  const prices = new Set([...sources.matchAll(PRICE_RE)].map((m) => Number(m[1]!.replace(/,/g, ""))));
  const phones = new Set([...sources.matchAll(PHONE_RE)].map((m) => m[0].replace(/\D/g, "").slice(-10)));
  const numbers = new Set([...sources.matchAll(NUMBER_RE)].map((m) => m[0].replace(/,/g, "")));
  return { times, prices, phones, numbers, text: norm(sources) };
}

/** Reasons a sentence is unsupported; empty when it is fine. */
export function unsupportedClaims(
  sentence: string,
  sheet: FactSheet,
  original: string,
  support = supportSets(`${factSheetText(sheet)}\n${original}`),
): string[] {
  const reasons: string[] = [];
  const orig = norm(original);
  const [lo, hi] = sheet.type === "restaurant_bar" ? sheet.facts.price.typical_main_usd : [Infinity, -Infinity];

  if (
    sheet.type === "online_service" &&
    !sheet.facts.official &&
    !/\?\s*$/.test(sentence) && // a question ("Is X official?") is not a claim
    /\bofficial(?:ly)?\b/i.test(sentence) &&
    !/\b(?:not|isn't|never) (?:an? )?official|\bunofficial\b|\bnot officially\b/i.test(sentence)
  ) {
    reasons.push(`calls ${sheet.name} official, but it is not an official ${sheet.affiliation} service`);
  }

  if (sheet.type === "online_service" && !sheet.facts.mobile_app && !/\?\s*$/.test(sentence) && APP_CLAIM_RE.test(sentence) && !NO_APP_RE.test(sentence)) {
    reasons.push(`offers a mobile app, but ${sheet.name} has none`);
  }
  for (const m of sentence.matchAll(EMAIL_RE)) {
    if (!support.text.includes(m[0].toLowerCase())) reasons.push(`email ${m[0]} not on the fact sheet`);
  }

  for (const m of sentence.matchAll(PERCENT_RE)) {
    if (!orig.includes(norm(m[0]))) reasons.push(`statistic "${m[0]}" not in the original`);
  }
  for (const m of sentence.matchAll(QUOTE_RE)) {
    if (!orig.includes(norm(m[1]!))) reasons.push("quote not in the original");
  }
  for (const m of sentence.matchAll(PRAISE_RE)) {
    if (!orig.includes(norm(m[0]))) reasons.push(`claim "${m[0]}" not in the original`);
  }
  for (const m of sentence.matchAll(SUPERLATIVE_RE)) {
    if (!orig.includes(norm(m[0]))) reasons.push(`claim "${m[0]}" not in the original`);
  }
  let rest = sentence;
  for (const m of sentence.matchAll(PHONE_RE)) {
    if (!support.phones.has(m[0].replace(/\D/g, "").slice(-10))) reasons.push(`phone ${m[0]} not on the fact sheet`);
    rest = rest.replace(m[0], " ");
  }
  for (const m of sentence.matchAll(TIME_RE)) {
    if (!support.times.has(minutes(m))) reasons.push(`time "${m[0]}" not on the fact sheet`);
    rest = rest.replace(m[0], " ");
  }
  for (const m of sentence.matchAll(PRICE_RE)) {
    const v = Number(m[1]!.replace(/,/g, ""));
    if (!support.prices.has(v) && !(v >= lo && v <= hi)) reasons.push(`price ${m[0]} not supported`);
    rest = rest.replace(m[0], " ");
  }
  rest = rest.replace(PERCENT_RE, " ");
  for (const m of rest.matchAll(NUMBER_RE)) {
    if (!support.numbers.has(m[0].replace(/,/g, ""))) reasons.push(`number ${m[0]} not supported`);
  }
  return [...new Set(reasons)];
}

/** Split a line into sentences, keeping list markers and headings whole. */
function sentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/);
}

/**
 * Remove every unsupported sentence from a rewrite. `original` is the page
 * before the rewrite; claims it already made are allowed to stay.
 */
export function factCheckRewrite(rewrite: string, sheet: FactSheet, original: string): FactCheckResult {
  const support = supportSets(`${factSheetText(sheet)}\n${original}`);
  const removed: RemovedClaim[] = [];
  const out: string[] = [];
  let inFence = false;

  for (const line of rewrite.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence || line.trim() === "") {
      out.push(line);
      continue;
    }
    const prefix = /^(\s*(?:[-*+]|\d+\.|#{1,6})\s+)/.exec(line)?.[1] ?? "";
    const kept: string[] = [];
    for (const s of sentences(line.slice(prefix.length))) {
      const reasons = unsupportedClaims(s, sheet, original, support);
      if (reasons.length) removed.push({ sentence: s.trim(), reasons });
      else kept.push(s);
    }
    if (kept.length) out.push(prefix + kept.join(" "));
  }
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n"), removed };
}

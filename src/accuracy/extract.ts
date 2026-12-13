/**
 * Typed value extraction for the accuracy questions. Rules only, no LLM judge:
 * each extractor pulls one value of the question's type out of an answer, or
 * returns null when the answer gives none or hedges.
 */
import { normalizeDomain, normalizeStreet, type Address, type ReservationChannel, type SignupChannel } from "./factsheet.js";

/** Phrases that mean "I don't know / go check", which turn a missing value into missing_or_hedged. */
const HEDGES = [
  /\bi (?:do not|don't|cannot|can't|couldn't|could not) (?:find|confirm|verify|know)\b/i,
  /\bnot (?:sure|certain)\b/i,
  /\b(?:no|not enough) (?:information|info|details)\b/i,
  /\b(?:best|recommend(?:ed)?|advisable) to (?:check|call|contact|confirm|verify)\b/i,
  /\b(?:please )?(?:check|confirm|verify) (?:with|on|directly|their)\b/i,
  /\bmay (?:vary|change|differ)\b/i,
  /\bunclear\b/i,
];

export function isHedged(text: string): boolean {
  return HEDGES.some((re) => re.test(text));
}

// ---------- phone ----------

export function extractPhone(text: string): string | null {
  const m = /(?:\+?1[\s.-]*)?\(?(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})\b/.exec(text);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

/**
 * Every US phone number in a page, most mentioned first. Skips numbers that
 * can't be US ones (area code or exchange starting 0/1) and digits right after
 * a foreign country code ("+66 2085 8888"): a hotel group's footer can list
 * its other properties' numbers before the restaurant's own.
 */
export function extractPhones(text: string): string[] {
  const counts = new Map<string, number>();
  const re = /(\+\d{1,3}[\s.-]*)?\(?\b(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})\b/g;
  for (const m of text.matchAll(re)) {
    if (m[1] && !/^\+1\b/.test(m[1].trim())) continue;
    if (!/^[2-9]/.test(m[2]!) || !/^[2-9]/.test(m[3]!)) continue;
    const n = `${m[2]}${m[3]}${m[4]}`;
    counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

// ---------- address ----------

const SUFFIX = "(?:street|st|avenue|ave|av|place|pl|road|rd|boulevard|blvd|lane|ln|drive|dr|way|square|sq|plaza)";

export function extractAddress(text: string): Address | null {
  const re = new RegExp(
    `\\b(\\d{1,5}(?:-\\d{1,5})?)\\s+((?:[nsew]\\.?|north|south|east|west)?\\s*[a-z0-9' ]{1,40}?\\s${SUFFIX})\\.?\\b`,
    "i",
  );
  const m = re.exec(text);
  if (!m) return null;
  return { number: m[1]!, street: m[2]!.trim().replace(/\s+/g, " ") };
}

export function sameAddress(a: Address, b: Address): boolean {
  return a.number.trim() === b.number.trim() && normalizeStreet(a.street) === normalizeStreet(b.street);
}

// ---------- times ----------

/** One time of day as minutes after midnight (0..1439). */
function parseTimeToken(tok: string): number | null {
  const t = tok.trim().toLowerCase().replace(/\./g, "");
  if (t === "midnight" || t === "12 midnight") return 0;
  if (t === "noon" || t === "midday") return 12 * 60;
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3]?.[0];
  if (h > 24 || min > 59) return null;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (!ap && !m[2]) return null; // a bare "5" is not a time
  return (h % 24) * 60 + min;
}

const TIME = String.raw`(?:midnight|noon|midday|\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|[ap]\b)|\d{1,2}:\d{2})`;
const RANGE = new RegExp(String.raw`(${TIME})\s*(?:-|–|—|to|until|till|through)\s*(${TIME})`, "i");
const CLOSE_AT = new RegExp(String.raw`\b(?:close[sd]?|closing(?: time)?(?: is)?|open (?:until|till|to)|until|till)\s*(?:at|around|by)?\s*(${TIME})`, "i");
const ANY_TIME = new RegExp(TIME, "gi");

/** The closing time named in the answer, in minutes after midnight. */
export function extractCloseTime(text: string): number | null {
  const close = CLOSE_AT.exec(text);
  if (close) return parseTimeToken(close[1]!);
  const range = RANGE.exec(text);
  if (range) return parseTimeToken(range[2]!);
  const all = [...text.matchAll(ANY_TIME)].map((m) => parseTimeToken(m[0]));
  const found = all.filter((x): x is number => x !== null);
  return found.length === 1 ? found[0]! : null;
}

export type OpenOrClosed = { closed: true } | { closed: false; open: number | null; close: number | null };

const MERIDIEM = /([ap])\.?m?\.?\s*$/i;

/**
 * Both ends of a time range in minutes. "3:00–5:00 PM" names AM/PM once: the first
 * end takes the second's, unless that would put it after the second end
 * ("11:00–2:00 PM" stays 11 AM).
 */
export function rangeMinutes(first: string, second: string): [number | null, number | null] {
  const b = parseTimeToken(second);
  let a = parseTimeToken(first);
  const mer = MERIDIEM.exec(second.trim());
  if (a !== null && b !== null && mer && !MERIDIEM.test(first.trim()) && /\d/.test(first)) {
    const inherited = parseTimeToken(`${first.trim()} ${mer[1]}m`);
    if (inherited !== null && inherited <= b) a = inherited;
  }
  return [a, b];
}

const DAY_WORDS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/**
 * The day's opening span from every time range that applies to it: earliest open,
 * latest close. Answers often list meal periods ("Breakfast 8-11 AM ... Dinner
 * 5-11 PM"), so the first range alone is only breakfast. When the answer names
 * other days too, only lines or clauses that mention this day are used.
 */
function daySpan(text: string, dayWord: string): { open: number | null; close: number | null } | null {
  const others = DAY_WORDS.filter((d) => d !== dayWord);
  const mentionsOthers = others.some((d) => new RegExp(String.raw`\b${d}`, "i").test(text));
  const parts = text.split(/\n|;/);
  const own = new RegExp(String.raw`\b${dayWord.slice(0, 3)}`, "i");
  const scope = mentionsOthers ? parts.filter((p) => own.test(p)) : parts;
  const ranges: Array<[number, number]> = [];
  for (const p of scope) {
    for (const m of p.matchAll(new RegExp(RANGE.source, "gi"))) {
      const [a, b] = rangeMinutes(m[1]!, m[2]!);
      if (a !== null && b !== null) ranges.push([a, b <= a ? b + 1440 : b]);
    }
  }
  if (!ranges.length) return null;
  return { open: Math.min(...ranges.map((r) => r[0])), close: Math.max(...ranges.map((r) => r[1])) % 1440 };
}

/** For "Is X open on Mondays, and if so what are the hours?" */
export function extractOpenOrClosed(text: string, dayWord = "monday"): OpenOrClosed | null {
  const t = text.toLowerCase();
  const closedRe = new RegExp(
    String.raw`\b(?:closed (?:on )?${dayWord}s?|${dayWord}s?:?\s*(?:closed|they're closed|it is closed|it's closed)|(?:is|are|it's|they're) not open (?:on )?${dayWord}s?|not open on ${dayWord}s?|doesn't open on ${dayWord}s?|does not open on ${dayWord}s?)`,
  );
  if (closedRe.test(t) || /^\s*no\b[,.]/.test(t)) return { closed: true };
  const span = daySpan(text, dayWord);
  if (span) return { closed: false, ...span };
  if (/^\s*yes\b/.test(t) || new RegExp(String.raw`\bopen (?:on )?${dayWord}s?\b`).test(t)) {
    return { closed: false, open: null, close: extractCloseTime(text) };
  }
  return null;
}

// ---------- price ----------

/** A USD amount or range, from "$25-$40", "$30 to 45", "around $35" or a "$$" rating mapped by `bands`. */
export function extractPriceRange(
  text: string,
  bands: Record<string, [number, number]> = {},
): [number, number] | null {
  // First range wins, so "mains are $26-$46, steaks $68-$74" reads as the mains.
  const range = /\$\s?(\d{1,4}(?:\.\d{2})?)\s*(?:-|–|—|to|and)\s*\$?\s?(\d{1,4}(?:\.\d{2})?)/.exec(text);
  if (range) return [Number(range[1]), Number(range[2])];
  // A bare range with no $ ("costs around 35–45 per person") still beats a menu table's
  // min-max. Two or three digits each side, not part of a time ("8:00–11:00"), phone or zip.
  const bare = /(?<![\d:.$])(\d{2,3})\s*(?:-|–|—|to)\s*(\d{2,3})(?![\d:])(?!\s*(?:am|pm|a\.m|p\.m)\b)/i.exec(text);
  if (bare && Number(bare[1]) < Number(bare[2])) return [Number(bare[1]), Number(bare[2])];
  const amounts = [...text.matchAll(/\$\s?(\d{1,4}(?:\.\d{2})?)(?!\d)/g)].map((m) => Number(m[1]));
  if (amounts.length) return [Math.min(...amounts), Math.max(...amounts)];
  const band = /(?:^|[\s(])(\${1,4})(?=[\s).,]|$)/.exec(text);
  if (band && bands[band[1]!]) return bands[band[1]!]!;
  return null;
}

export const rangesOverlap = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];

// ---------- yes / no ----------

const NEG = /\b(?:no|not|doesn't|does not|don't|do not|isn't|is not|aren't|are not|cannot|can't|without|lacks?|limited to no|unfortunately)\b/i;
const POS = /\b(?:yes|yeah|offers?|has|have|serves?|features?|includes?|available|accessible|takes?|accepts?|welcomes?|lists?|shows?|posts?|displays?|tracks?)\b/i;

/**
 * Yes/no from the opening sentence, where engines put the direct answer.
 * `topic` (e.g. "vegetarian", "wheelchair", "reservation") must appear in that sentence
 * unless it starts with an explicit Yes or No.
 */
export function extractBoolean(text: string, topic?: RegExp): boolean | null {
  const first = (text.trim().split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  if (/^yes\b/i.test(first)) return true;
  if (/^no\b/i.test(first)) return false;
  if (topic && !topic.test(first)) return null;
  if (NEG.test(first)) return false;
  if (POS.test(first)) return true;
  return null;
}

const CHANNELS: Array<[ReservationChannel, RegExp]> = [
  ["resy", /\bresy\b/i],
  ["opentable", /\bopen\s?table\b/i],
  ["tock", /\b(?:explore)?tock\b/i],
  ["sevenrooms", /\bseven\s?rooms\b/i],
  ["phone", /\b(?:call|phone|calling|by telephone)\b/i],
  ["website", /\b(?:website|online form|their site|book online)\b/i],
];

export function extractReservations(text: string): { accepts: boolean | null; channels: ReservationChannel[] } {
  const t = text.toLowerCase();
  let accepts = extractBoolean(text, /reserv|book/i);
  // Strong negatives always win. Weak ones ("bar seats are first-come", "no
  // reservations needed for the bar") only count when the answer did not already say yes.
  if (/\b(?:walk-ins? only|doesn't take reservations|does not take reservations|don't take reservations|do not take reservations)\b/.test(t)) {
    accepts = false;
  } else if (accepts !== true && /\b(?:no reservations|first[- ]come)\b/.test(t)) {
    accepts = false;
  }
  const channels = CHANNELS.filter(([, re]) => re.test(text)).map(([c]) => c);
  if (accepts === null && channels.some((c) => c !== "phone")) accepts = true;
  return { accepts, channels };
}

// ---------- online services ----------

/** Every domain named in the answer, normalised ("www.quad.example/clubs" -> "quad.example"). */
export function extractDomains(text: string): string[] {
  const found = [...text.matchAll(/\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/[^\s)]*)?/gi)]
    .filter((m) => !/@/.test(text.slice(Math.max(0, m.index! - 1), m.index!)))
    .map((m) => normalizeDomain(m[1]!));
  return [...new Set(found)];
}

export function extractEmail(text: string): string | null {
  const m = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i.exec(text);
  return m ? m[0].toLowerCase() : null;
}

/** "Is X an official <affiliation> service?" Independent or student-run means no. */
export function extractOfficial(text: string): boolean | null {
  const first = (text.trim().split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  if (/^no\b/i.test(first)) return false;
  if (/^yes\b/i.test(first)) return true;
  if (/\b(?:not (?:an? )?official|unofficial|independent(?:ly)?|student[- ](?:run|built|made|founded)|not (?:affiliated|endorsed|run by)|isn't (?:affiliated|official|run by)|third[- ]party)\b/i.test(text)) return false;
  if (/\b(?:official|run by|operated by|managed by|affiliated with|part of)\b/i.test(text)) return true;
  return null;
}

/** "Is X free?" */
export function extractFree(text: string): boolean | null {
  const first = (text.trim().split(/(?<=[.!?])\s+/)[0] ?? "").trim();
  if (/^yes\b/i.test(first)) return true;
  if (/^no\b/i.test(first)) return false;
  if (/\b(?:not free|paid|subscription|costs? \$|\$\d|fee|premium plan)\b/i.test(text)) return false;
  if (/\b(?:free|no cost|at no charge|costs? nothing)\b/i.test(text)) return true;
  return null;
}

/** "Does X have a mobile app?" Web-only means no. */
export function extractMobileApp(text: string): boolean | null {
  if (/\b(?:web[- ]only|only (?:a |as a )?(?:web|website|browser)|no (?:mobile )?app|(?:doesn't|does not|don't) (?:have|offer) (?:a |an )?(?:mobile |dedicated )?app|not (?:available )?on (?:the )?(?:app store|google play))\b/i.test(text)) return false;
  return extractBoolean(text, /\bapp\b|ios|android|mobile|app store|google play/i) ??
    (/\b(?:app store|google play|ios app|android app|mobile app)\b/i.test(text) ? true : null);
}

const SIGNUPS: Array<[SignupChannel, RegExp]> = [
  ["university_email", /\b(?:\.edu|school email|university email|student email|uni\b|columbia email|lionmail|campus email)/i],
  ["google", /\b(?:google (?:account|sign[- ]in|login)|sign in with google|continue with google)\b/i],
  ["app", /\b(?:download the app|app store|google play|in the app)\b/i],
  ["website", /\b(?:on (?:the|their|its) (?:website|site)|create an account|sign[- ]up page|online form|register on)\b/i],
];

export function extractSignup(text: string): SignupChannel[] {
  return SIGNUPS.filter(([, re]) => re.test(text)).map(([c]) => c);
}

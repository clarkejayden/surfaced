/**
 * The fact sheet (2b): about 8 facts about the target business, pre-filled from
 * its sources, with disagreements flagged, then confirmed or corrected by the
 * owner. Accuracy scoring and the rewrite fact-check both compare against the
 * confirmed sheet only.
 *
 * Two business types share the pipeline:
 * - "restaurant_bar": a venue with hours, prices and a menu; sources are its own
 *   site, Google Business Profile and Yelp.
 * - "online_service": a website or app with no storefront (e.g. a student-club
 *   site such as Quad); sources are its own site and any other pages about it.
 */

export type BusinessType = "restaurant_bar" | "online_service";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

/** Times are "HH:MM", 24h. A close of "00:00" or "01:30" means after midnight. */
export type DayHours = { closed: true } | { closed: false; open: string; close: string };

export type ReservationChannel = "phone" | "resy" | "opentable" | "tock" | "website" | "sevenrooms";

export interface Address {
  number: string; // "837"
  street: string; // "Washington Street"
  city?: string;
  region?: string;
  postal_code?: string;
}

/** Restaurant or bar facts. Field names follow prompts/accuracy_questions.json. */
export interface Facts {
  address: Address;
  phone: string; // as written; compared on the last 10 digits
  hours: Record<Day, DayHours>;
  price: {
    typical_main_usd: [number, number];
    /** How "$"-style ratings map to USD for this business, e.g. { "$$": [15, 30] }. */
    bands?: Record<string, [number, number]>;
  };
  reservations: { accepts: boolean; channels: ReservationChannel[] };
  menu: { vegetarian_options: boolean };
  accessibility: { wheelchair: boolean };
}

export type FactKey = keyof Facts;
export const FACT_KEYS: FactKey[] = ["address", "phone", "hours", "price", "reservations", "menu", "accessibility"];

export type SignupChannel = "university_email" | "google" | "website" | "app";

/** Online service facts (no storefront). Field names follow prompts/accuracy_questions_online_service.json. */
export interface OnlineServiceFacts {
  /** Bare domain, e.g. "quad.example". */
  website: string;
  /** Is it an official service of the `affiliation` (e.g. the university)? */
  official: boolean;
  free: boolean;
  signup: { channels: SignupChannel[] };
  lists_deadlines: boolean;
  lists_events: boolean;
  mobile_app: boolean;
  contact_email: string;
}

export type OnlineFactKey = keyof OnlineServiceFacts;
export const ONLINE_FACT_KEYS: OnlineFactKey[] = [
  "website", "official", "free", "signup", "lists_deadlines", "lists_events", "mobile_app", "contact_email",
];

export const factKeysFor = (type: BusinessType): string[] =>
  type === "restaurant_bar" ? FACT_KEYS : ONLINE_FACT_KEYS;

interface SheetBase {
  business_id: string;
  name: string;
  aliases: string[];
  /** Where customers are: "the Meatpacking District", or "Columbia" for a campus service. */
  area_name: string;
  website?: string;
  /** Set once the owner has confirmed every field. Scoring refuses an unconfirmed sheet. */
  confirmed_at?: string;
}

export interface RestaurantFactSheet extends SheetBase {
  type: "restaurant_bar";
  cuisine?: string;
  facts: Facts;
}

export interface OnlineServiceFactSheet extends SheetBase {
  type: "online_service";
  /** How customers describe it, used in questions: "student club website". */
  descriptor: string;
  /** One sentence on what it does, used in the FAQ and structured data. */
  description: string;
  /** The institution it could be confused with or attached to: "Columbia University". */
  affiliation: string;
  facts: OnlineServiceFacts;
}

export type FactSheet = RestaurantFactSheet | OnlineServiceFactSheet;
export type BusinessInfo = Omit<RestaurantFactSheet, "facts" | "confirmed_at"> | Omit<OnlineServiceFactSheet, "facts" | "confirmed_at">;

export type FactSourceKind = "own_site" | "google_business_profile" | "yelp" | "app_store" | "other";

/** What one source says. Any field may be missing. */
export interface FactSourceReading {
  source: FactSourceKind;
  url: string;
  fetched_at: string;
  facts: Partial<Facts> | Partial<OnlineServiceFacts>;
}

export interface FieldDraft {
  field: string;
  /** The pre-filled value: the most common reading, ties broken by source priority. */
  value: unknown;
  /** Every reading, so the confirm screen can show who says what. */
  readings: Array<{ source: FactSourceKind; url: string; value: unknown }>;
  /** True when two sources give different values: the confirm screen highlights it. */
  disagreement: boolean;
}

export type FactSheetDraft = BusinessInfo & { fields: Record<string, FieldDraft> };

/**
 * Tie-break order. For a venue, Google Business Profile is what engines cite most
 * (Kian's answer 1). For an online service, its own site is the authority.
 */
const PRIORITY: Record<BusinessType, FactSourceKind[]> = {
  restaurant_bar: ["google_business_profile", "own_site", "yelp", "app_store", "other"],
  online_service: ["own_site", "app_store", "other", "google_business_profile", "yelp"],
};

/** Canonical form for comparing two readings of the same field. */
export function canonical(field: string, value: unknown): string {
  if (field === "phone") return String(value).replace(/\D/g, "").slice(-10);
  if (field === "website") return normalizeDomain(String(value));
  if (field === "contact_email") return String(value).trim().toLowerCase();
  if (field === "signup") return stableStringify([...(value as OnlineServiceFacts["signup"]).channels].sort());
  if (field === "address") {
    const a = value as Address;
    return `${a.number.trim()} ${normalizeStreet(a.street)}`;
  }
  if (field === "reservations") {
    const r = value as Facts["reservations"];
    return JSON.stringify({ accepts: r.accepts, channels: [...r.channels].sort() });
  }
  return stableStringify(value);
}

/** JSON with object keys sorted at every level, so key order never causes a false disagreement. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

const STREET_WORDS: Record<string, string> = {
  street: "st", st: "st", avenue: "ave", ave: "ave", av: "ave", place: "pl", pl: "pl",
  road: "rd", rd: "rd", boulevard: "blvd", blvd: "blvd", lane: "ln", ln: "ln", drive: "dr", dr: "dr",
  west: "w", w: "w", east: "e", e: "e", north: "n", n: "n", south: "s", s: "s",
};

/** "West 14th Street" and "W 14 St" both become "w 14 st". */
export function normalizeStreet(street: string): string {
  return street
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/^(\d+)(st|nd|rd|th)$/, "$1"))
    .map((w) => STREET_WORDS[w] ?? w)
    .join(" ");
}

/** "https://www.Quad.example/clubs" -> "quad.example". */
export function normalizeDomain(s: string): string {
  return s.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
}

/** Pre-fill the sheet from its sources and flag where they disagree. */
export function draftFactSheet(business: BusinessInfo, readings: FactSourceReading[]): FactSheetDraft {
  const priority = PRIORITY[business.type];
  const ordered = [...readings].sort((a, b) => priority.indexOf(a.source) - priority.indexOf(b.source));
  const fields: Record<string, FieldDraft> = {};

  for (const field of factKeysFor(business.type)) {
    const rs = ordered
      .map((r) => ({ source: r.source, url: r.url, value: (r.facts as Record<string, unknown>)[field] }))
      .filter((r) => r.value !== undefined);
    const counts = new Map<string, { n: number; first: number }>();
    rs.forEach((r, i) => {
      const key = canonical(field, r.value);
      const c = counts.get(key);
      if (c) c.n++;
      else counts.set(key, { n: 1, first: i });
    });
    let best: { n: number; first: number } | undefined;
    for (const c of counts.values()) {
      if (!best || c.n > best.n || (c.n === best.n && c.first < best.first)) best = c;
    }
    fields[field] = {
      field,
      value: best ? rs[best.first]!.value : undefined,
      readings: rs,
      disagreement: counts.size > 1,
    };
  }
  return { ...business, fields };
}

/**
 * The owner's confirm step. `corrections` replaces any pre-filled value.
 * Throws if a field is still empty, so scoring never runs on a guessed sheet.
 */
export function confirmFactSheet(
  draft: FactSheetDraft,
  corrections: Partial<Facts> | Partial<OnlineServiceFacts> = {},
  confirmedAt: string = new Date().toISOString(),
): FactSheet {
  const facts: Record<string, unknown> = {};
  const missing: string[] = [];
  for (const field of factKeysFor(draft.type)) {
    const v = (corrections as Record<string, unknown>)[field] ?? draft.fields[field]?.value;
    if (v === undefined) missing.push(field);
    facts[field] = v;
  }
  if (missing.length) throw new Error(`Fact sheet incomplete; owner must fill: ${missing.join(", ")}`);
  const { fields: _fields, ...business } = draft;
  return { ...business, facts, confirmed_at: confirmedAt } as unknown as FactSheet;
}

export function assertConfirmed(sheet: FactSheet): void {
  if (!sheet.confirmed_at) throw new Error("Fact sheet not confirmed by the owner yet");
}

export function isRestaurant(sheet: FactSheet): sheet is RestaurantFactSheet {
  return sheet.type === "restaurant_bar";
}

/** Minutes after midnight. Closing times after midnight count as the next day (e.g. 01:30 -> 1530). */
export function toMinutes(hhmm: string, isClose = false, openHHMM?: string): number {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  let mins = h * 60 + m;
  if (isClose && openHHMM !== undefined && mins <= toMinutes(openHHMM)) mins += 24 * 60;
  return mins;
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  if (h === 0 && m === 0) return "midnight";
  if (h === 12 && m === 0) return "noon";
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

const DAY_NAMES: Record<Day, string> = {
  mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday",
};
export const dayName = (d: Day) => DAY_NAMES[d];

export function formatHours(h: DayHours): string {
  return h.closed ? "Closed" : `${formatTime(h.open)} to ${formatTime(h.close)}`;
}

export function formatAddress(a: Address): string {
  const tail = [a.city, [a.region, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return `${a.number} ${a.street}${tail ? `, ${tail}` : ""}`;
}

/**
 * The list of businesses the parser looks for: the target, the local pack
 * around the venue, and any business an engine names that we hadn't seen.
 * Name matching itself is the shared `findMentions()` (src/scoring/match.ts).
 */
import { findMentions, normalize } from "../scoring/match.js";
import type { Business } from "../shared/types.js";

/** "Da Capo Ristorante" -> "da_capo_ristorante". */
export function slugId(name: string): string {
  return (
    normalize(name)
      .replace(/'/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "business"
  );
}

const SUFFIXES = [
  "restaurant",
  "ristorante",
  "trattoria",
  "nyc",
  "new york",
  "ny",
  "meatpacking",
  "meatpacking district",
  "west village",
  "chelsea",
  // Boroughs and neighbourhoods: "Beat The Bomb Brooklyn" is also "Beat The Bomb".
  "brooklyn",
  "manhattan",
  "queens",
  "bronx",
  "the bronx",
  "staten island",
  "dumbo",
  "williamsburg",
  "soho",
  "tribeca",
  "harlem",
  "midtown",
  "greenwich village",
  "east village",
  "lower east side",
  "upper east side",
  "upper west side",
  "bar and restaurant",
  "bar and grill",
];

/**
 * Other names an answer might use for a business: without "The", without a
 * trailing "Restaurant"/"NYC"/neighbourhood, without a " - tagline" or
 * "(location)". Aliases shorter than 4 letters, or a single common word, are
 * dropped so "The Standard" never matches every "standard".
 */
export function autoAliases(name: string): string[] {
  const out = new Set<string>();
  const base = name.split(/\s[-|–—:]\s|\s\(/)[0]!.trim();
  const candidates = [base];
  for (const c of [...candidates]) {
    for (const s of SUFFIXES) {
      const re = new RegExp(`\\s+${s.split(" ").map((w) => (w === "and" ? "(?:&|and)" : w)).join("\\s*")}$`, "i");
      if (re.test(c)) candidates.push(c.replace(re, "").trim());
    }
  }
  for (const c of [...candidates]) {
    if (/^the\s/i.test(c) && c.split(/\s+/).length >= 3) candidates.push(c.replace(/^the\s+/i, ""));
  }
  for (const c of candidates) {
    const n = normalize(c);
    if (n === normalize(name) || n.length < 4) continue;
    if (!n.includes(" ") && COMMON_WORDS.has(n)) continue;
    out.add(c);
  }
  return [...out];
}

const COMMON_WORDS = new Set([
  "standard", "market", "kitchen", "tavern", "grill", "cafe", "bistro", "bar", "lounge",
  "diner", "pizza", "tacos", "sushi", "steakhouse", "brasserie", "the", "club", "house", "room",
]);

export function domainOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return LISTING_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? undefined : host;
  } catch {
    return undefined;
  }
}

/** Hosts that are listings or platforms, never a business's own domain. */
const LISTING_HOSTS = [
  "google.com", "maps.google.com", "goo.gl", "yelp.com", "tripadvisor.com", "opentable.com", "resy.com",
  "instagram.com", "facebook.com", "toasttab.com", "squareup.com", "doordash.com", "ubereats.com",
  "grubhub.com", "seamless.com", "exploretock.com", "sevenrooms.com", "linktr.ee",
];

export function makeBusiness(name: string, opts: { website?: string; aliases?: string[] } = {}): Business {
  const domain = domainOf(opts.website);
  return {
    id: slugId(name),
    name: name.trim(),
    aliases: [...new Set([...(opts.aliases ?? []), ...autoAliases(name)])],
    domains: domain ? [domain] : [],
  };
}

/**
 * `name` is `base` with where it is added on: "Joe's Pizza on Carmine Street",
 * "Bleecker Street Pizza - West Village", "Joe's Pizza (Carmine St)". The base
 * needs two words or more, so "Pizza on Bleecker" doesn't become a place called "Pizza".
 */
export function isLocatedName(name: string, base: string): boolean {
  const n = normalize(name).trim();
  const b = normalize(base).trim();
  if (b.split(/\s+/).length < 2 || n.length <= b.length || !n.startsWith(b)) return false;
  return /^\s*(?:on|at|in|near|[-–—|,(])\s*\S/.test(n.slice(b.length));
}

export class Roster {
  private byId = new Map<string, Business>();
  readonly targetId: string;

  constructor(target: Business, others: Business[] = []) {
    this.targetId = target.id;
    this.add(target);
    for (const b of others) this.add(b);
  }

  /** Add a business unless one of its names already belongs to someone on the roster. Returns the roster's id for it. */
  add(b: Business): string {
    // Compare without spaces and punctuation, so "Los Tacos No.1" and "Los Tacos No. 1" merge.
    const key = (n: string) => normalize(n).replace(/[^a-z0-9]+/g, "");
    const names = [b.name, ...b.aliases].map(key);
    for (const existing of this.byId.values()) {
      const theirs = [existing.name, ...existing.aliases].map(key);
      const located = [existing.name, ...existing.aliases].some((n) => isLocatedName(b.name, n));
      if (names.some((n) => theirs.includes(n)) || located) {
        for (const d of b.domains) if (!existing.domains.includes(d)) existing.domains.push(d);
        // "Joe's Pizza on Carmine Street" is Joe's Pizza: keep the longer name so answers using it count.
        if (located && !existing.aliases.includes(b.name)) existing.aliases.push(b.name);
        return existing.id;
      }
    }
    let id = b.id;
    for (let i = 2; this.byId.has(id); i++) id = `${b.id}_${i}`;
    this.byId.set(id, { ...b, id, aliases: [...b.aliases], domains: [...b.domains] });
    return id;
  }

  get(id: string): Business | undefined {
    return this.byId.get(id);
  }

  get target(): Business {
    return this.byId.get(this.targetId)!;
  }

  all(): Business[] {
    return [...this.byId.values()];
  }

  mentions(text: string): string[] {
    return findMentions(text, this.all());
  }

  nameOf(id: string): string {
    return this.byId.get(id)?.name ?? id;
  }
}

const NOT_NAMES =
  /^(why|vibe|price|prices|best for|tip|tips|note|notes|budget|location|hours|what to order|must[- ]try|atmosphere|highlights?|pros|cons|top picks?|summary|overview|reservations?|address|good for|cuisine|ambiance|ambience|recommended|bottom line|quick (?:comparison|picks?|guide|take)|comparison|at a glance|key takeaways?|final thoughts|in short|options|more options|other options|also consider|honou?rable mentions?|best (?:overall|options|bets?)|for (?:groups|dates?|drinks|lunch|dinner|brunch))\b/i;

/**
 * Whole headings that aren't businesses ("Where", "Booking", "For kids") and bare
 * neighbourhood names ("DUMBO"). Matched whole, so "Time Out Market" still counts.
 */
const HEADINGS =
  /^(?:where|when|time|times|experience|ages?|planning|booking|transit|getting there|parking|cost|costs|duration|group size|for kids|kids|families|what to expect|accessibility|brooklyn|manhattan|queens|the bronx|bronx|staten island|dumbo|williamsburg|soho|tribeca|harlem|midtown|chelsea|meatpacking(?: district)?|west village|greenwich village|east village|lower east side|upper (?:east|west) side)$/i;

/** Words that mark a section heading, not a business ("Top Late-Night Spots"). */
const SECTION_WORDS = /\b(spots|comparison|options|picks|recommendations|alternatives|places to|where to)\b/i;

/**
 * Topic words that label a category, not a business ("Arts", "Finance",
 * "Academic & Career", "Business School"). A candidate made only of these
 * (plus "&", "and", "or", "for", commas) is a heading: as a rival it would
 * match every answer that uses the word.
 */
const GENERIC_WORDS = new Set(
  `academic academics activities activity advocacy app apps art arts athletics business career careers
  clubs club community conversation creative creativity culture cultural debate discussion events event
  finance financial food fun games graduate graduates hobbies hobby identity ideas interest interests
  investing low-key media music networking people performance performances performing pre-professional
  professional publications recreation religious school schools science service skills special sports
  stem student students tech technology theater theatre undergraduate undergraduates website websites
  wellness workshops writing chess consulting`.split(/\s+/),
);
const CONNECTORS = new Set(["&", "and", "or", "for", "the", "a", ""]);
const isGenericLabel = (name: string) => {
  const words = name.toLowerCase().split(/[\s,/]+/).filter((w) => !CONNECTORS.has(w));
  return words.length > 0 && words.every((w) => GENERIC_WORDS.has(w));
};

/** "Monday, December 14", "Dec. 18", "Thursday–Friday, December 17–18": dates, not names. */
const DATE_LABEL = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d)/i;

/**
 * Business names an answer lists without us knowing them yet: bold text that
 * opens a list item or forms a heading, e.g. "- **Pastis** – French bistro".
 * Heuristic, so callers only add these to the roster, never score them alone.
 */
export function extractCandidateNames(markdown: string): string[] {
  const lines = markdown.split("\n").map((l) => l.trim());
  const clean = (raw: string | undefined): string | undefined => {
    if (!raw) return undefined;
    const name = raw.trim().replace(/[:–—-]+$/, "").trim().replace(/^\d+[.)]\s*/, "");
    if (!name || NOT_NAMES.test(name) || HEADINGS.test(name) || SECTION_WORDS.test(name) || name.endsWith("?")) return undefined;
    // "Start with LionHub." is advice; a name doesn't end in a full stop.
    if (/[^.]\.$/.test(name) && !/\b[A-Z][a-z]?\.$/.test(name)) return undefined;
    if (isGenericLabel(name) || DATE_LABEL.test(name)) return undefined;
    if (name.split(/\s+/).length > 6 || !/^[A-Z0-9'"“‘(]/.test(name)) return undefined;
    return name;
  };
  const itemName = (t: string) =>
    clean(
      (/^(?:[-*+]|\d+[.)])\s+\*\*([^*]{2,60})\*\*/.exec(t) ??
        // "- Brass Monkey (55 Little W 12th St): ..." — a plain list item with an address
        /^(?:[-*+]|\d+[.)])\s+([^()*:]{2,60}?)\s+\([^)]*\d[^)]*\)\s*[:–—-]/.exec(t))?.[1],
    );
  const out: string[] = [];
  lines.forEach((t, i) => {
    const item = itemName(t);
    if (item) {
      out.push(item);
      return;
    }
    const heading = /^#{2,4}\s+(?:\d+[.)]\s*)?\**([^*#]{2,60}?)\**\s*$/.exec(t);
    if (!heading) return;
    // A heading over a list of places is a section label ("Casual & Pubs"), not a place.
    const next = lines.slice(i + 1).find((l) => l) ?? "";
    if (itemName(next)) return;
    const name = clean(heading[1]);
    if (name) out.push(name);
  });
  return out;
}

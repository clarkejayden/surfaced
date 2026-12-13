/**
 * The fix journey: what happens between "here's what to change" and "did it
 * work?", with nothing for the owner to fill in.
 *
 *  1. After a check we keep a copy of the business's site: the homepage and its
 *     main pages (menu, hours, about…). That's the "before".
 *  2. Every day we read the site again and spot what's new. New text on the
 *     site is the owner's change, and it's live.
 *  3. We search Google for a few words of that new text on the site. Found:
 *     Google has read the change (that takes days; it can't have had the words
 *     before, since they're new since the copy).
 *  4. Then real AI is re-checked on the same questions, by itself. If Google
 *     never shows the words, we re-check RECHECK_AFTER_DAYS after the change.
 *
 * Text that changes on its own (an events list, an Instagram feed) can look
 * like a change, so the owner can say "that's not my change" and we fold it
 * into the copy. Netlify Blobs ("journey") on Netlify, memory locally; the
 * hourly scheduled function moves journeys on (advanceJourneys).
 */
import type { CustomGrid, ProfileId } from "./profiles.js";

/** When we can't see Google pick the change up, re-check after this long anyway. */
export const RECHECK_AFTER_DAYS = 7;
/** How often to read the site and search Google again. */
export const SCAN_EVERY_HOURS = 24;
/** The homepage plus at most this many of its main pages. */
export const MAX_SUBPAGES = 4;
const SITE_CHECK_TIMEOUT_MS = 12_000;
const DAY = 86_400_000;
/** Lines kept per page (enough to tell old text from new). */
const MAX_LINES = 400;

export interface PageCopy {
  url: string;
  /** The page's text lines, in order. */
  lines: string[];
}

export interface Change {
  /** When we spotted it. */
  at: string;
  /** The page it's on. */
  url: string;
  /** The new lines, as they read on the page (a few, for the owner to recognise). */
  lines: string[];
  /** A few words from the new text, searched for in Google. */
  phrase: string;
}

export type JourneyInfo = Pick<Journey, "business_id" | "business_name" | "website" | "profile" | "grid">;

export interface Journey {
  business_id: string;
  business_name: string;
  website?: string;
  profile?: ProfileId;
  grid?: CustomGrid;
  /** The site as it was after the last check: what a change is compared with. */
  pages: PageCopy[];
  copied_at: string;
  last_scan?: string;
  /** What's new on the site since the copy, once we spot it. */
  change?: Change;
  /** Google has the new words: a search for them on the site finds the page. */
  indexed?: { ok: boolean; at: string };
  /** When the automatic re-check was started. */
  rechecked_at?: string;
  /** The change before this one, re-checked: shown until a new change is spotted. */
  previous?: { lines: string[]; rechecked_at: string };
}

export type JourneyStep = "change" | "google" | "recheck" | "done";

/** Where the owner is: the first step not yet done. */
export function currentStep(j: Journey | null): JourneyStep {
  if (!j || !j.change) return "change";
  if (j.rechecked_at) return "done";
  if (!j.indexed?.ok && !pastWait(j)) return "google";
  return "recheck";
}

const pastWait = (j: Journey, now = new Date()) => !!j.change && now.getTime() - new Date(j.change.at).getTime() >= RECHECK_AFTER_DAYS * DAY;

/** When the automatic re-check runs: as soon as Google has the change, else a week after it. */
export function recheckAt(j: Journey): string | null {
  if (!j.change) return null;
  if (j.indexed?.ok) return j.indexed.at;
  return new Date(new Date(j.change.at).getTime() + RECHECK_AFTER_DAYS * DAY).toISOString();
}

export function readyToRecheck(j: Journey, now = new Date()): boolean {
  return !!j.change && !j.rechecked_at && (!!j.indexed?.ok || pastWait(j, now));
}

export function needsScan(j: Journey, now = new Date()): boolean {
  if (j.rechecked_at || j.indexed?.ok) return false;
  return !j.last_scan || now.getTime() - new Date(j.last_scan).getTime() >= SCAN_EVERY_HOURS * 3_600_000;
}

// ---------- reading a site ----------

/** A line folded so case, punctuation, links and spacing don't count as a change. */
export function fold(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[^a-z0-9$'.:]+/g, " ")
    // Sentence-ending stops and colons; "3.50" and "4:00" keep theirs.
    .replace(/[.:]+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Text that changes by itself: copyright years, cookie notices, "open now", dates. */
const NOISE = /©|copyright|cookie|all rights reserved|open now|closed now|closes (?:soon|at)|opens (?:soon|at)|\b20\d\d\b/i;

/** A page's text as lines worth comparing: long enough to mean something, not noise. */
export function pageLines(markdown: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of markdown.split(/\n+/)) {
    const line = raw.replace(/^[#>*\-+\s|]+/, "").trim();
    const f = fold(line);
    if (f.length < 20 || NOISE.test(line) || seen.has(f)) continue;
    seen.add(f);
    out.push(line);
    if (out.length >= MAX_LINES) break;
  }
  return out;
}

/** Lines on the page now that weren't there before (compared folded). */
export function newLines(before: string[], now: string[]): string[] {
  const had = new Set(before.map(fold));
  return now.filter((l) => !had.has(fold(l)));
}

/** A few words from the new text to search Google for: the longest run of plain words, at most 7. */
export function searchPhrase(lines: string[]): string {
  let best = "";
  for (const l of lines) {
    for (const run of fold(l).split(/[.:$]+/)) {
      const words = run.split(" ").filter(Boolean).slice(0, 7);
      const p = words.join(" ");
      if (words.length >= 3 && p.length > best.length) best = p;
    }
  }
  return best;
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** The site's main pages from its homepage links: menu, hours, about, contact… (same site only). */
export function mainPages(homepage: string, markdown: string, max = MAX_SUBPAGES): string[] {
  const host = hostOf(homepage);
  const found: string[] = [];
  for (const m of markdown.matchAll(/\[([^\]]{1,60})\]\(([^)\s]+)\)/g)) {
    const [, text, href] = m;
    let url: string;
    try {
      url = new URL(href!, homepage).toString().replace(/#.*$/, "");
    } catch {
      continue;
    }
    if (hostOf(url) !== host || url.replace(/\/$/, "") === homepage.replace(/\/$/, "")) continue;
    if (!/menu|hour|about|contact|location|visit|reserv|book|order|faq|event|private|story/i.test(`${text} ${url}`)) continue;
    if (/\.(?:pdf|jpe?g|png|gif|webp)$/i.test(url) || found.includes(url)) continue;
    found.push(url);
    if (found.length >= max) break;
  }
  return found;
}

export interface Checkers {
  /** The page's text (with its links), or null when it doesn't load. */
  fetchPage: (url: string, signal?: AbortSignal) => Promise<string | null>;
  /** Google result URLs for a query. */
  searchGoogle: (query: string, signal?: AbortSignal) => Promise<string[]>;
}

/** Copy the site: the homepage and its main pages. */
export async function copySite(website: string, check: Checkers, signal = AbortSignal.timeout(SITE_CHECK_TIMEOUT_MS)): Promise<PageCopy[]> {
  const home = await check.fetchPage(website, signal).catch(() => null);
  if (home === null) return [];

  // Share one time budget across the entire copy. A slow subpage must not
  // prevent us from saving the homepage and other pages we already read.
  const linked = await Promise.all(mainPages(website, home).map(async (url) => {
    const markdown = await check.fetchPage(url, signal).catch(() => null);
    return markdown === null ? [] : [{ url, lines: pageLines(markdown) }];
  }));
  return [{ url: website, lines: pageLines(home) }, ...linked.flat()];
}

/** Start (or restart) a journey from a fresh copy of the site, keeping a finished change to show. */
export function startFromCopy(was: Journey | null, info: JourneyInfo, pages: PageCopy[], now = new Date()): Journey {
  const previous = was?.change && was.rechecked_at ? { lines: was.change.lines, rechecked_at: was.rechecked_at } : was?.previous;
  return { ...info, pages, copied_at: now.toISOString(), ...(previous ? { previous } : {}) };
}

/** Read the site again: spot a change, then look for it in Google. */
export async function scanJourney(j: Journey, check: Checkers, now = new Date(), signal = AbortSignal.timeout(SITE_CHECK_TIMEOUT_MS)): Promise<Journey> {
  const at = now.toISOString();
  const next: Journey = { ...j };
  if (!next.change) {
    const reads = await Promise.all(j.pages.map(async page => ({
      page,
      markdown: await check.fetchPage(page.url, signal).catch(() => null),
    })));
    if (reads.every(({ markdown }) => markdown === null)) return j;
    next.last_scan = at;
    for (const { page, markdown } of reads) {
      if (markdown === null) continue;
      const added = newLines(page.lines, pageLines(markdown));
      const phrase = searchPhrase(added);
      if (added.length && phrase) {
        next.change = { at, url: page.url, lines: added.slice(0, 5), phrase };
        break;
      }
    }
  }
  if (next.change && !next.indexed?.ok && !signal.aborted) {
    const host = hostOf(next.change.url);
    const urls = await check.searchGoogle(`"${next.change.phrase}" site:${host}`, signal).catch(() => null);
    if (urls === null && j.change) return j;
    if (urls !== null) {
      next.last_scan = at;
      next.indexed = { ok: urls.some((u) => hostOf(u) === host), at };
    }
  }
  return next;
}

/** "That's not my change": fold the spotted lines into the copy and keep watching. */
export function ignoreChange(j: Journey): Journey {
  if (!j.change) return j;
  const { url, lines } = j.change;
  const pages = j.pages.map((p) => (p.url === url ? { ...p, lines: [...p.lines, ...lines] } : p));
  const { change: _c, indexed: _i, ...rest } = j;
  return { ...rest, pages };
}

/** The real checkers: String's page fetch and Google search. */
export async function stringCheckers(): Promise<Checkers> {
  const s = await import("../engines/string.js");
  return {
    fetchPage: async (url, signal) => {
      const page = await s.fetchMarkdown(url, { executeJS: true, signal });
      return page.status >= 400 || !page.markdown.trim() ? null : page.markdown;
    },
    searchGoogle: async (query, signal) => (await s.searchGoogle(query, { location: "New York, NY" }, { signal })).results.flatMap((r) => (r.url ? [r.url] : [])),
  };
}

// ---------- storage ----------

const memory = new Map<string, Journey>();

async function store() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const s = getStore({ name: "journey", consistency: "strong" });
    await s.list({ prefix: "__probe__" });
    return s;
  } catch {
    return null;
  }
}

export async function getJourney(businessId: string): Promise<Journey | null> {
  const s = await store();
  const j = s ? ((await s.get(businessId, { type: "json" })) as Journey | null) : (memory.get(businessId) ?? null);
  // Journeys saved by the first version (a form, no site copy) don't count.
  return j?.business_id && Array.isArray(j.pages) ? j : null;
}

export async function putJourney(j: Journey): Promise<Journey> {
  const s = await store();
  if (s) await s.setJSON(j.business_id, j);
  else memory.set(j.business_id, j);
  return j;
}

export async function listJourneys(): Promise<Journey[]> {
  const s = await store();
  if (!s) return [...memory.values()];
  const { blobs } = await s.list();
  const all = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }) as Promise<Journey | null>));
  return all.filter((j): j is Journey => !!j?.business_id && Array.isArray(j.pages));
}

/**
 * After a live check: copy the site as the new "before". Only when there's no
 * copy yet or the last change has been re-checked: re-copying while we wait
 * for a change would swallow one made since the last daily read.
 */
export async function recopyAfterCheck(info: JourneyInfo, check: Checkers, now = new Date()): Promise<Journey | null> {
  if (!info.website) return null;
  const was = await getJourney(info.business_id);
  if (was && !was.rechecked_at) return was;
  const pages = await copySite(info.website, check);
  if (!pages.length) return was;
  return putJourney(startFromCopy(was, info, pages, now));
}

/**
 * The hourly step: read the sites due a look (at most `max`), and return the
 * journeys ready for their re-check (marked as started, so they start once).
 */
export async function advanceJourneys(check: Checkers, now = new Date(), max = 5): Promise<Journey[]> {
  const ready: Journey[] = [];
  let scanned = 0;
  for (const j of await listJourneys()) {
    let cur = j;
    if (scanned < max && needsScan(cur, now)) {
      scanned++;
      cur = await putJourney(await scanJourney(cur, check, now));
    }
    if (ready.length < max && readyToRecheck(cur, now)) ready.push(await putJourney({ ...cur, rechecked_at: now.toISOString() }));
  }
  return ready;
}

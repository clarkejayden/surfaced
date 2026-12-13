/**
 * The fix journey: what happens between "here's what to change" and "did it
 * work?". A re-check only means something once the change is live and Google
 * has read it again, which takes days, so the report leads the owner through:
 *
 *  1. Make the change (the plan says what and where).
 *  2. It's live: we load the page and find the new words on it.
 *  3. Google has read it: a Google search for those words on the site finds
 *     them (Google re-reads pages on its own schedule, usually days to two weeks).
 *  4. Re-check: real AI is asked the same questions again, automatically, once
 *     Google has the change, or after RECHECK_AFTER_DAYS if we can't tell.
 *
 * Netlify Blobs ("journey") on Netlify, memory locally. The hourly scheduled
 * function moves journeys on (see advanceJourneys).
 */
import type { CustomGrid, ProfileId } from "./profiles.js";

/** When we can't see Google pick the change up, re-check after this long anyway. */
export const RECHECK_AFTER_DAYS = 7;
/** How often to look again for the change on the page and in Google. */
export const VERIFY_EVERY_HOURS = 24;
const DAY = 86_400_000;
/** Google can't have re-read a page this soon after a change: words it finds this early were there before. */
const ALREADY_WITHIN_MS = 3_600_000;

export interface Journey {
  business_id: string;
  business_name: string;
  website?: string;
  profile?: ProfileId;
  grid?: CustomGrid;
  /** What the owner changed, in their words (e.g. "Added our hours to the homepage"). */
  change: string;
  /** The page they changed. */
  url: string;
  /** A few words from the new text, to look for on the page and in Google. */
  phrase?: string;
  changed_at: string;
  /** The change is on the page (we found the words, or the page loads when there are none to look for). */
  live?: { ok: boolean; at: string };
  /**
   * Google has the new words: a search for them on the site finds the page.
   * `already`: Google found them within the first hour, too soon to be the change
   * (Google takes days), so they were there before and can't show it.
   */
  indexed?: { ok: boolean; at: string; already?: boolean };
  last_verified?: string;
  /** When the automatic re-check was started. */
  rechecked_at?: string;
}

export type JourneyStep = "change" | "live" | "google" | "recheck" | "done";

/** Where the owner is: the first step not yet done. */
export function currentStep(j: Journey | null): JourneyStep {
  if (!j) return "change";
  if (j.rechecked_at) return "done";
  if (!j.live?.ok) return "live";
  if (!j.indexed?.ok && !pastWait(j)) return "google";
  return "recheck";
}

const pastWait = (j: Journey, now = new Date()) => now.getTime() - new Date(j.changed_at).getTime() >= RECHECK_AFTER_DAYS * DAY;

/** When the automatic re-check runs: as soon as Google has the change, else after the wait. */
export function recheckAt(j: Journey): string {
  if (j.indexed?.ok) return j.indexed.at;
  return new Date(new Date(j.changed_at).getTime() + RECHECK_AFTER_DAYS * DAY).toISOString();
}

/** Ready for the automatic re-check: live, and Google has it (or we've waited long enough), not yet re-checked. */
export function readyToRecheck(j: Journey, now = new Date()): boolean {
  return !j.rechecked_at && !!j.live?.ok && (!!j.indexed?.ok || pastWait(j, now));
}

/** Time to look again: something isn't confirmed yet and the last look was a while ago. */
export function needsVerify(j: Journey, now = new Date()): boolean {
  if (j.rechecked_at || (j.live?.ok && (j.indexed?.ok || j.indexed?.already))) return false;
  return !j.last_verified || now.getTime() - new Date(j.last_verified).getTime() >= VERIFY_EVERY_HOURS * 3_600_000;
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[^a-z0-9$'.:]+/g, " ")
    .trim();

/** The owner's words are on the page (case, punctuation and spacing aside). */
export function pageHas(markdown: string, phrase: string): boolean {
  const p = fold(phrase);
  return !!p && fold(markdown).includes(p);
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export interface Checkers {
  /** The page's text, or null when it doesn't load. */
  fetchPage: (url: string) => Promise<string | null>;
  /** Google result URLs for a query. */
  searchGoogle: (query: string) => Promise<string[]>;
}

/** Look for the change on the page and in Google; returns the journey with what we found. */
export async function verifyJourney(j: Journey, check: Checkers, now = new Date()): Promise<Journey> {
  const at = now.toISOString();
  const next: Journey = { ...j, last_verified: at };
  if (!j.live?.ok) {
    const page = await check.fetchPage(j.url).catch(() => null);
    const ok = page !== null && (!j.phrase || pageHas(page, j.phrase));
    next.live = { ok, at };
  }
  // Only words we can search for tell us Google has re-read the page; without them we wait instead.
  // Words Google had before the change stay unusable: finding them later would prove nothing either.
  if (next.live?.ok && !j.indexed?.ok && !j.indexed?.already && j.phrase) {
    const host = hostOf(j.url);
    const urls = await check.searchGoogle(`"${j.phrase.replace(/"/g, "")}" site:${host}`).catch(() => [] as string[]);
    const found = urls.some((u) => hostOf(u) === host);
    const tooSoon = now.getTime() - new Date(j.changed_at).getTime() < ALREADY_WITHIN_MS;
    next.indexed = found && tooSoon ? { ok: false, at, already: true } : { ok: found, at };
  }
  return next;
}

/** The real checkers: String's page fetch and Google search. */
export async function stringCheckers(): Promise<Checkers> {
  const s = await import("../engines/string.js");
  return {
    fetchPage: async (url) => {
      const page = await s.fetchMarkdown(url, { executeJS: true, readable: true });
      return page.status >= 400 || !page.markdown.trim() ? null : page.markdown;
    },
    searchGoogle: async (query) => (await s.searchGoogle(query, { location: "New York, NY" })).results.flatMap((r) => (r.url ? [r.url] : [])),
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
  return j?.business_id ? j : null;
}

export async function putJourney(j: Journey): Promise<Journey> {
  const s = await store();
  if (s) await s.setJSON(j.business_id, j);
  else memory.set(j.business_id, j);
  return j;
}

export async function clearJourney(businessId: string): Promise<void> {
  const s = await store();
  if (s) await s.delete(businessId);
  else memory.delete(businessId);
}

export async function listJourneys(): Promise<Journey[]> {
  const s = await store();
  if (!s) return [...memory.values()];
  const { blobs } = await s.list();
  const all = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }) as Promise<Journey | null>));
  return all.filter((j): j is Journey => !!j?.business_id);
}

/**
 * The hourly step: look again where something isn't confirmed, and return the
 * journeys ready for their re-check (marked as started, so they start once).
 */
export async function advanceJourneys(check: Checkers, now = new Date(), max = 5): Promise<Journey[]> {
  const ready: Journey[] = [];
  for (const j of await listJourneys()) {
    let cur = j;
    if (needsVerify(cur, now)) cur = await putJourney(await verifyJourney(cur, check, now));
    if (ready.length < max && readyToRecheck(cur, now)) ready.push(await putJourney({ ...cur, rechecked_at: now.toISOString() }));
  }
  return ready;
}

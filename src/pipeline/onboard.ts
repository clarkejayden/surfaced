/**
 * Onboarding a business we've never seen: find it on Google near the venue,
 * read its website, and list the nearby places it competes with.
 */
import { cached } from "../cache/cache.js";
import { fetchMarkdown, searchPlaces, type SearchPlace } from "../engines/string.js";
import type { AreaSpec } from "../engines/index.js";
import { normalize } from "../scoring/match.js";
import type { Business, Snapshot } from "../shared/types.js";
import { makeBusiness, slugId } from "./roster.js";

export interface OnboardedBusiness {
  business: Business;
  place?: SearchPlace;
  competitors: Business[];
  /** The Google Maps entries the competitors came from, in the same order (address, rating, category). */
  rivalPlaces?: SearchPlace[];
}

function tokens(s: string): Set<string> {
  return new Set(normalize(s).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 1));
}

/** Jaccard overlap of name words, 0..1. */
export function nameSimilarity(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const w of x) if (y.has(w)) inter++;
  return inter / (x.size + y.size - inter);
}

/** Pick the place that is the business the owner typed, or undefined if none is close. */
export function pickPlace(name: string, places: SearchPlace[]): SearchPlace | undefined {
  let best: { p: SearchPlace; s: number } | undefined;
  for (const p of places) {
    const s = nameSimilarity(name, p.name);
    if (!best || s > best.s) best = { p, s };
  }
  return best && best.s >= 0.5 ? best.p : undefined;
}

export async function onboardBusiness(
  name: string,
  area: AreaSpec,
  opts: { website?: string; competitorQueries?: string[]; maxCompetitors?: number } = {},
): Promise<OnboardedBusiness> {
  const where = { location: area.location, coordinates: { ...area.coordinates, radius: area.coordinates.radius ?? 1500 } };

  const found = await cached("onboard", { v: 1, q: name, where }, () => searchPlaces(name, where));
  const place = pickPlace(name, found);
  const business = makeBusiness(place?.name ?? name, { website: opts.website ?? place?.url, aliases: place && normalize(place.name) !== normalize(name) ? [name] : [] });

  const queries = opts.competitorQueries ?? ["restaurants", "bars"];
  const nearby: SearchPlace[] = [];
  for (const q of queries) {
    nearby.push(...(await cached("onboard", { v: 1, q, where }, () => searchPlaces(q, where))));
  }
  const seen = new Set([slugId(business.name)]);
  const competitors: Business[] = [];
  const rivalPlaces: SearchPlace[] = [];
  for (const p of nearby) {
    const id = slugId(p.name);
    if (seen.has(id) || nameSimilarity(p.name, business.name) >= 0.5) continue;
    seen.add(id);
    competitors.push(makeBusiness(p.name, { website: p.url }));
    rivalPlaces.push(p);
    if (competitors.length >= (opts.maxCompetitors ?? 40)) break;
  }
  return { business, place, competitors, rivalPlaces };
}

/** The business's own homepage as a frozen snapshot, for 2a and the fact sheet. */
export async function snapshotOwnSite(business: Business, url: string): Promise<Snapshot | undefined> {
  const page = await cached("snapshots", { v: 1, url }, () => fetchMarkdown(url, { executeJS: true, readable: true }));
  if (page.status >= 400 || !page.markdown.trim()) return undefined;
  return {
    id: `${business.id}.own_site`,
    url,
    kind: "own_site",
    business_id: business.id,
    fetched_at: new Date().toISOString(),
    markdown: page.markdown,
  };
}

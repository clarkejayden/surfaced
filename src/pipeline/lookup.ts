/**
 * The first step of a check, like a search: the owner types a name, we find it
 * on Google Maps across New York and work out what kind of place it is from
 * its Maps category. The start page asks a clarifying question only for what
 * this can't settle: which of several matches is theirs, or what kind of
 * place it is when the category doesn't say.
 */
import { cacheGet, cachePut } from "../cache/cache.js";
import { searchPlaces, type SearchPlace } from "../engines/string.js";
import { normalize } from "../scoring/match.js";
import { QUAD } from "../shared/quad.js";
import { nameSimilarity } from "./onboard.js";
import type { ProfileId } from "./profiles.js";

export interface LookupCandidate {
  name: string;
  address?: string;
  category?: string;
  rating?: number;
  reviews?: number;
  website?: string;
  /** The kind of check this place gets, when its category says; else null (we ask). */
  kind: ProfileId | null;
}

export interface Lookup {
  query: string;
  candidates: LookupCandidate[];
}

const NEW_YORK = { location: "New York, NY", coordinates: { latitude: 40.73, longitude: -73.99, radius: 15000 } };

const RESTAURANT = /restaurant|\bbar\b|caf[eé]|coffee|bistro|brasserie|grill|\bpub\b|tavern|bakery|diner|pizz|sushi|steak|eatery|wine|cocktail|lounge|brewery|deli|food/i;
const EXPERIENCE =
  /amusement|escape|entertainment|attraction|bowling|arcade|laser|museum|gallery|\bgame|axe|karaoke|golf|theat|cinema|climbing|trampoline|kart|park|tour|experience|activit|studio|workshop|class|spa|venue/i;

/** The kind of check a Google Maps category points to, or null when it doesn't say. */
export function kindFromCategory(category: string | undefined): ProfileId | null {
  if (!category) return null;
  // Both or neither ("Night club", "Event venue & bar"): too close to call, so we ask.
  const food = RESTAURANT.test(category);
  const fun = EXPERIENCE.test(category);
  if (food && !fun) return "restaurant";
  if (fun && !food) return "experience";
  return null;
}

const isQuad = (q: string) => [QUAD.name, ...QUAD.aliases].map(normalize).includes(normalize(q));

/** Close matches for what the owner typed, best first (at most 4). */
export function pickCandidates(query: string, places: SearchPlace[]): LookupCandidate[] {
  return places
    .map((p) => ({ p, s: nameSimilarity(query, p.name) }))
    .filter(({ p, s }) => s >= 0.34 || normalize(p.name).includes(normalize(query)))
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map(({ p }) => ({ name: p.name, address: p.address, category: p.category, rating: p.rating, reviews: p.reviews, website: p.url, kind: kindFromCategory(p.category) }));
}

export async function lookupBusiness(query: string): Promise<Lookup> {
  const q = query.trim();
  if (isQuad(q)) return { query: q, candidates: [{ name: QUAD.name, website: `https://${QUAD.domains[0]}`, category: "Website", kind: "quad" }] };
  // Cache only lookups that found something: an empty one (no key, a hiccup) shouldn't stick.
  const key = { v: 1, q, where: NEW_YORK };
  let places = (await cacheGet<SearchPlace[]>("lookup", key).catch(() => undefined)) ?? [];
  if (!places.length) {
    places = await searchPlaces(q, NEW_YORK).catch(() => [] as SearchPlace[]);
    if (places.length) await cachePut("lookup", key, places).catch(() => undefined);
  }
  return { query: q, candidates: pickCandidates(q, places) };
}

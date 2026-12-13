/**
 * Coordinates for the competitor map. Google Maps results through String give
 * addresses, not coordinates, so we look the addresses up with the US Census
 * geocoder (free, no key; US addresses only). Cached, so a place is looked up
 * once. A place we can't place is left off the map.
 */
import { cacheGet, cachePut } from "../cache/cache.js";
import type { SearchPlace } from "../engines/string.js";
import type { LatLng } from "../shared/mapmath.js";

export interface MapPlace extends LatLng {
  name: string;
  /** AI named this place in its answers (they're who's taking your customers). */
  ai?: boolean;
  rating?: number;
  reviews?: number;
  category?: string;
}

export interface CompetitorMap {
  /** The business itself, when its address could be placed. */
  you?: MapPlace;
  /** Nearby places competing for the same customers. */
  rivals: MapPlace[];
}

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";

/** An address's coordinates, or null when the Census geocoder can't place it. */
export async function geocode(address: string, fetchFn: typeof fetch = fetch): Promise<LatLng | null> {
  const a = address.replace(/,?\s*(United States|USA)$/i, "").trim();
  if (!a) return null;
  // Only places found are cached: a lookup that failed (a hiccup, a timeout) is tried again next time.
  const key = { v: 1, a };
  const hit = await cacheGet<LatLng>("geocode", key).catch(() => undefined);
  if (hit) return hit;
  if (process.env.CACHE_ONLY === "1") return null;
  try {
    const url = `${CENSUS}?${new URLSearchParams({ address: a, benchmark: "Public_AR_Current", format: "json" })}`;
    const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: { addressMatches?: Array<{ coordinates?: { x?: number; y?: number } }> } };
    const c = body.result?.addressMatches?.[0]?.coordinates;
    if (typeof c?.x !== "number" || typeof c.y !== "number") return null;
    const at = { lat: c.y, lng: c.x };
    await cachePut("geocode", key, at).catch(() => undefined);
    return at;
  } catch {
    return null;
  }
}

const asMapPlace = (p: SearchPlace, at: LatLng): MapPlace => ({ name: p.name, lat: at.lat, lng: at.lng, rating: p.rating, reviews: p.reviews, category: p.category });

/** The business and up to `max` rivals on a map (looked up a few at a time). */
export async function competitorMap(you: SearchPlace | undefined, rivals: SearchPlace[], max = 12, fetchFn: typeof fetch = fetch): Promise<CompetitorMap> {
  const look = async (p: SearchPlace) => (p.address ? geocode(p.address, fetchFn) : null);
  // All at once: the map has a few seconds on screen, and one address at a time took too long.
  const picked = rivals.filter((r) => r.address).slice(0, max);
  const [mine, ...spots] = await Promise.all([you ? look(you) : Promise.resolve(null), ...picked.map(look)]);
  const placed = picked.flatMap((p, i) => (spots[i] ? [asMapPlace(p, spots[i]!)] : []));
  // Rivals far from the business (a chain's other branch, a mis-match) would stretch the map: keep those within ~3 km.
  const near = mine ? placed.filter((p) => Math.abs(p.lat - mine.lat) < 0.03 && Math.abs(p.lng - mine.lng) < 0.04) : placed;
  return { ...(you && mine ? { you: asMapPlace(you, mine) } : {}), rivals: near };
}

/** "52 Gansevoort St, New York, NY 10014" -> ", New York, NY": the city and state to add to a bare street address. */
export function cityOf(address: string | undefined): string {
  const m = address?.replace(/,?\s*(United States|USA)$/i, "").match(/,\s*([^,]+),\s*([A-Z]{2})\b/);
  return m ? `, ${m[1]!.trim()}, ${m[2]}` : ", New York, NY";
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Put the places AI names on the map, marked as AI's picks: those already on it
 * are tagged, the rest placed from the address on AI's own place card (a bare
 * street, so the business's city is added). Too far away or not placeable: left off.
 */
export async function withAiPicks(
  map: CompetitorMap,
  picks: Array<{ name: string; address?: string; rating?: number; reviews?: number; category?: string }>,
  city: string,
  fetchFn: typeof fetch = fetch,
): Promise<CompetitorMap> {
  const onMap = new Map(map.rivals.map((r) => [norm(r.name), r]));
  const rivals = map.rivals.map((r) => (picks.some((p) => norm(p.name) === norm(r.name)) ? { ...r, ai: true } : r));
  const missing = picks.filter((p) => !onMap.has(norm(p.name)) && p.address);
  const spots = await Promise.all(missing.map((p) => geocode(/,/.test(p.address!) && /\b[A-Z]{2}\b/.test(p.address!) ? p.address! : `${p.address}${city}`, fetchFn)));
  const you = map.you;
  for (const [i, p] of missing.entries()) {
    const at = spots[i];
    if (!at || (you && (Math.abs(at.lat - you.lat) >= 0.03 || Math.abs(at.lng - you.lng) >= 0.04))) continue;
    rivals.push({ name: p.name, lat: at.lat, lng: at.lng, rating: p.rating, reviews: p.reviews, category: p.category, ai: true });
  }
  return { ...map, rivals };
}

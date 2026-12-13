/**
 * The business's Google reviews and photos, for the check's scan, from
 * Google's Places API (New). Not an agent: two kinds of plain requests.
 *
 *  1. Text Search for the business by name and address, asking only for the
 *     fields we show (rating, review count, the reviews Google shares, photo
 *     references). One request.
 *  2. For each photo (at most MAX_PHOTOS), the photo endpoint with
 *     skipHttpRedirect, which returns a public image URL. The key stays on
 *     the server; the page only gets that URL.
 *
 * Needs GOOGLE_MAPS_API_KEY (Places API (New) enabled). Without it this
 * returns null and the scan skips the two steps. Results are cached per place
 * for a day, so re-checks don't pay twice. Costs about $0.08 a check at
 * Google's list prices (Text Search with reviews and photos, ~6 photo lookups).
 */
import { cacheGet, cachePut } from "../cache/cache.js";

export const MAX_PHOTOS = 6;
const MAX_REVIEWS = 5;
const API = "https://places.googleapis.com/v1";
const FIELDS = ["places.id", "places.displayName", "places.formattedAddress", "places.rating", "places.userRatingCount", "places.reviews", "places.photos", "places.googleMapsUri"].join(",");

export interface GoogleReview {
  author: string;
  /** Link to the reviewer's Google profile (Google asks for attribution). */
  author_url?: string;
  rating: number;
  text: string;
  /** "a month ago", as Google words it. */
  when?: string;
}

export interface GoogleListing {
  name: string;
  address?: string;
  rating?: number;
  reviews_count?: number;
  maps_url?: string;
  reviews: GoogleReview[];
  /** Public image URLs, safe to put in the page. */
  photos: string[];
}

export const googleAvailable = () => !!process.env.GOOGLE_MAPS_API_KEY?.trim();

type RawPlace = {
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  reviews?: Array<{
    rating?: number;
    text?: { text?: string };
    originalText?: { text?: string };
    relativePublishTimeDescription?: string;
    authorAttribution?: { displayName?: string; uri?: string };
  }>;
  photos?: Array<{ name?: string }>;
};

/** Google's answer as what the scan shows: reviews with text, best first; photo references. */
export function readPlace(p: RawPlace): { listing: Omit<GoogleListing, "photos">; photoNames: string[] } {
  const reviews = (p.reviews ?? [])
    .map((r) => ({
      author: r.authorAttribution?.displayName?.trim() || "A Google reviewer",
      author_url: r.authorAttribution?.uri,
      rating: r.rating ?? 0,
      text: (r.text?.text ?? r.originalText?.text ?? "").trim(),
      when: r.relativePublishTimeDescription,
    }))
    .filter((r) => r.text)
    .slice(0, MAX_REVIEWS);
  return {
    listing: { name: p.displayName?.text ?? "", address: p.formattedAddress, rating: p.rating, reviews_count: p.userRatingCount, maps_url: p.googleMapsUri, reviews },
    photoNames: (p.photos ?? []).flatMap((x) => (x.name ? [x.name] : [])).slice(0, MAX_PHOTOS),
  };
}

/** The business's Google listing with reviews and photos, or null (no key, not found, an error). */
export async function googleListing(name: string, address: string | undefined, fetchFn: typeof fetch = fetch): Promise<GoogleListing | null> {
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!key) return null;
  const query = [name, address?.replace(/,?\s*(United States|USA)$/i, "")].filter(Boolean).join(", ");
  const cacheKey = { v: 1, query, day: new Date().toISOString().slice(0, 10) };
  const hit = await cacheGet<GoogleListing>("google-places", cacheKey).catch(() => undefined);
  if (hit) return hit;
  try {
    const res = await fetchFn(`${API}/places:searchText`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
      body: JSON.stringify({ textQuery: query, maxResultCount: 1, languageCode: "en" }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const place = ((await res.json()) as { places?: RawPlace[] }).places?.[0];
    if (!place) return null;
    const { listing, photoNames } = readPlace(place);
    const photos = await Promise.all(
      photoNames.map(async (n) => {
        const r = await fetchFn(`${API}/${n}/media?maxWidthPx=800&skipHttpRedirect=true&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
        if (!r?.ok) return null;
        const uri = ((await r.json().catch(() => ({}))) as { photoUri?: string }).photoUri;
        return uri && /^https:\/\//.test(uri) ? uri : null;
      }),
    );
    const out: GoogleListing = { ...listing, photos: photos.filter((u): u is string => !!u) };
    if (out.reviews.length || out.photos.length) await cachePut("google-places", cacheKey, out).catch(() => undefined);
    return out;
  } catch {
    return null;
  }
}

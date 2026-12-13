/**
 * "Confirm your facts" for any business: pre-fill its fact sheet from what a
 * live check already fetched (the Google listing and the website's text), with
 * no extra calls. The owner fills in or corrects the rest and confirms; only a
 * confirmed sheet is used to grade what AI says (score.ts refuses anything else).
 *
 * Readings are best effort: the listing gives address and phone (its hours are
 * only a status like "Closes soon · 1 AM"); the website may give hours,
 * reservations, vegetarian options, wheelchair access and a price range.
 */
import { extractAddress, extractOpenOrClosed, extractPhone, extractPhones, extractPriceRange, extractReservations } from "./extract.js";
import { DAYS, draftFactSheet, type DayHours, type FactSheetDraft, type Facts, type FactSourceReading } from "./factsheet.js";

const DAY_WORDS: Record<(typeof DAYS)[number], string> = {
  mon: "monday",
  tue: "tuesday",
  wed: "wednesday",
  thu: "thursday",
  fri: "friday",
  sat: "saturday",
  sun: "sunday",
};

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export interface ListingLike {
  address?: string;
  phone?: string;
  url?: string;
}

/** What the Google listing says: address and phone, when they look real. */
export function listingReading(place: ListingLike, url: string, at: string): FactSourceReading | null {
  const facts: Partial<Facts> = {};
  const address = place.address ? extractAddress(place.address) : null;
  if (address) facts.address = address;
  const phone = place.phone ? extractPhone(place.phone) : null;
  if (phone) facts.phone = phone;
  return Object.keys(facts).length ? { source: "google_business_profile", url, fetched_at: at, facts } : null;
}

/**
 * What the business's own website text says. `listingPhone` is the Google
 * listing's number: when the site mentions it too, that's the one we read, so
 * another number on the page (a sister venue, a hotel desk) isn't mistaken
 * for the restaurant's.
 */
export function websiteReading(markdown: string, url: string, at: string, listingPhone?: string): FactSourceReading | null {
  const facts: Partial<Facts> = {};
  const phones = extractPhones(markdown);
  const phone = listingPhone && phones.includes(listingPhone) ? listingPhone : phones[0];
  if (phone) facts.phone = phone;
  const address = extractAddress(markdown);
  if (address) facts.address = address;

  // Hours: only when every day can be read; a partial week would mislead.
  const week: Partial<Record<(typeof DAYS)[number], DayHours>> = {};
  for (const d of DAYS) {
    const r = extractOpenOrClosed(markdown, DAY_WORDS[d]);
    if (r?.closed) week[d] = { closed: true };
    else if (r && r.open !== null && r.close !== null) week[d] = { closed: false, open: hhmm(r.open), close: hhmm(r.close) };
  }
  if (DAYS.every((d) => week[d])) facts.hours = week as Facts["hours"];

  const price = extractPriceRange(markdown);
  if (price && price[0] >= 5 && price[1] <= 200 && price[0] < price[1]) facts.price = { typical_main_usd: price };

  const res = extractReservations(markdown);
  if (res.accepts !== null) facts.reservations = { accepts: res.accepts, channels: res.channels };
  if (/\bvegetarian|\bvegan\b/i.test(markdown)) facts.menu = { vegetarian_options: true };
  if (/wheelchair[- ]accessible|\bwheelchair access/i.test(markdown)) facts.accessibility = { wheelchair: true };

  return Object.keys(facts).length ? { source: "own_site", url, fetched_at: at, facts } : null;
}

/** The draft the owner confirms. Fields no source gave stay empty for the owner to fill. */
export function draftForBusiness(
  business: { id: string; name: string; website?: string },
  areaName: string,
  sources: { place?: ListingLike; placeUrl?: string; site?: { url: string; markdown: string } },
  at = new Date().toISOString(),
): FactSheetDraft {
  const listing = sources.place ? listingReading(sources.place, sources.placeUrl ?? "https://www.google.com/maps", at) : null;
  const readings = [listing, sources.site ? websiteReading(sources.site.markdown, sources.site.url, at, (listing?.facts as Partial<Facts> | undefined)?.phone) : null].filter((r): r is FactSourceReading => !!r);
  return draftFactSheet({ type: "restaurant_bar", business_id: business.id, name: business.name, aliases: [], area_name: areaName, website: business.website }, readings);
}

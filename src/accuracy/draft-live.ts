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
import { extractAddress, extractOpenOrClosed, extractPhone, extractPhones, extractPriceRange } from "./extract.js";
import { DAYS, draftFactSheet, type DayHours, type FactSheetDraft, type Facts, type FactSourceReading, type ReservationChannel } from "./factsheet.js";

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

  const res = siteReservations(markdown);
  if (res) facts.reservations = res;
  if (/\bvegetarian|\bvegan\b/i.test(markdown)) facts.menu = { vegetarian_options: true };
  if (/wheelchair[- ]accessible|\bwheelchair access/i.test(markdown)) facts.accessibility = { wheelchair: true };

  return Object.keys(facts).length ? { source: "own_site", url, fetched_at: at, facts } : null;
}

const NO_RESERVATIONS =
  /\b(?:walk[- ]ins? only|no reservations|(?:do not|don't|does not|doesn't) (?:take|accept) reservations|reservations are not (?:accepted|available|taken)|first[- ]come,? first[- ]served)\b/i;
const BOOKING_SERVICES: Array<[ReservationChannel, RegExp]> = [
  ["resy", /\bresy(?:\.com)?\b/i],
  ["opentable", /\bopen\s?table(?:\.com)?\b/i],
  ["tock", /\bexploretock\.com\b|\b(?:on|via|through) tock\b/i],
  ["sevenrooms", /\bseven\s?rooms(?:\.com)?\b/i],
];
const BOOKING_PHRASE =
  /\b(?:(?:make|book|request) (?:a )?(?:reservation|table)|reservations? (?:are )?(?:recommended|required|available|accepted|encouraged)|reserve (?:a table|online)|book online)\b|\[\s*(?:reservations?|reserve(?: a table)?|book a table)\s*\]\(/i;
const BY_PHONE = /\b(?:call|phone)\b[^.\n]{0,40}\breserv|\breserv[^.\n]{0,40}\b(?:call|phone)\b/i;

/**
 * Whether the website says it takes reservations, and how. A whole page isn't
 * an AI answer: "website" or "book" turns up on any site (Facebook, "visit our
 * website"), so only a booking service, a booking phrase or a stated "no
 * reservations" counts. Nothing clear: null, for the owner to fill in.
 */
export function siteReservations(markdown: string): Facts["reservations"] | null {
  if (NO_RESERVATIONS.test(markdown)) return { accepts: false, channels: [] };
  const channels = BOOKING_SERVICES.filter(([, re]) => re.test(markdown)).map(([c]) => c);
  const phone = BY_PHONE.test(markdown);
  const phrase = BOOKING_PHRASE.test(markdown);
  if (phone) channels.push("phone");
  // A booking phrase with no service or phone number named: they book on their own site.
  if (phrase && !channels.length) channels.push("website");
  return channels.length ? { accepts: true, channels } : null;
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

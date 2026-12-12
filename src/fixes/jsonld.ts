/**
 * schema.org JSON-LD built only from the confirmed fact sheet, so every value
 * in it is one the owner approved. Ready to paste into the site's <head>.
 * - restaurant or bar: Restaurant
 * - online service: Organization + WebSite, plus one Event per event the owner
 *   supplies (engines read Event markup for "what's on this week" questions)
 */
import {
  DAYS,
  dayName,
  normalizeDomain,
  type FactSheet,
  type OnlineServiceFactSheet,
  type RestaurantFactSheet,
} from "../accuracy/factsheet.js";

export function e164(phone: string): string {
  const d = phone.replace(/\D/g, "").slice(-10);
  return `+1-${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

export function restaurantJsonLd(sheet: RestaurantFactSheet, extra: { sameAs?: string[] } = {}): Record<string, unknown> {
  const f = sheet.facts;
  const a = f.address;
  const openingHoursSpecification = DAYS.flatMap((d) => {
    const h = f.hours[d];
    return h.closed ? [] : [{ "@type": "OpeningHoursSpecification", dayOfWeek: dayName(d), opens: h.open, closes: h.close }];
  });
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: sheet.name,
    ...(sheet.aliases.length ? { alternateName: sheet.aliases } : {}),
    ...(sheet.website ? { url: sheet.website } : {}),
    ...(sheet.cuisine ? { servesCuisine: sheet.cuisine } : {}),
    telephone: e164(f.phone),
    address: {
      "@type": "PostalAddress",
      streetAddress: `${a.number} ${a.street}`,
      ...(a.city ? { addressLocality: a.city } : {}),
      ...(a.region ? { addressRegion: a.region } : {}),
      ...(a.postal_code ? { postalCode: a.postal_code } : {}),
      addressCountry: "US",
    },
    openingHoursSpecification,
    priceRange: `$${f.price.typical_main_usd[0]}-$${f.price.typical_main_usd[1]}`,
    acceptsReservations: f.reservations.accepts,
    ...(extra.sameAs?.length ? { sameAs: extra.sameAs } : {}),
  };
  // Vegetarian options are not a cuisine, and schema.org has no business-level diet
  // field (suitableForDiet is per menu item), so the FAQ states it instead.
  if (f.accessibility.wheelchair) {
    ld.amenityFeature = [{ "@type": "LocationFeatureSpecification", name: "Wheelchair accessible", value: true }];
  }
  return ld;
}

/** Organization + WebSite graph for a service with no storefront. */
export function onlineServiceJsonLd(sheet: OnlineServiceFactSheet, extra: { sameAs?: string[] } = {}): Record<string, unknown> {
  const url = `https://${normalizeDomain(sheet.facts.website)}`;
  const orgId = `${url}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: sheet.name,
        ...(sheet.aliases.length ? { alternateName: sheet.aliases } : {}),
        url,
        email: sheet.facts.contact_email,
        description: sheet.description,
        ...(extra.sameAs?.length ? { sameAs: extra.sameAs } : {}),
      },
      { "@type": "WebSite", name: sheet.name, url, publisher: { "@id": orgId } },
    ],
  };
}

/** One event listed on the service, as the owner supplies it (never invented). */
export interface ListedEvent {
  name: string;
  /** ISO 8601 date or date-time. */
  startDate: string;
  endDate?: string;
  /** The hosting club or organization. */
  organizer: string;
  /** A room or venue; omit for online events. */
  location?: string;
  url?: string;
  description?: string;
}

export function eventJsonLd(e: ListedEvent): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.name,
    startDate: e.startDate,
    ...(e.endDate ? { endDate: e.endDate } : {}),
    eventAttendanceMode: e.location
      ? "https://schema.org/OfflineEventAttendanceMode"
      : "https://schema.org/OnlineEventAttendanceMode",
    location: e.location
      ? { "@type": "Place", name: e.location }
      : { "@type": "VirtualLocation", ...(e.url ? { url: e.url } : {}) },
    organizer: { "@type": "Organization", name: e.organizer },
    ...(e.url ? { url: e.url } : {}),
    ...(e.description ? { description: e.description } : {}),
  };
}

/** The main JSON-LD block for the business, by type. */
export function businessJsonLd(sheet: FactSheet): Record<string, unknown> {
  return sheet.type === "restaurant_bar" ? restaurantJsonLd(sheet) : onlineServiceJsonLd(sheet);
}

/** The <script> tag to paste into the website. */
export function jsonLdScriptTag(ld: Record<string, unknown>): string {
  return `<script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n</script>`;
}

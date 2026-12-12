/**
 * schema.org Restaurant JSON-LD built only from the confirmed fact sheet, so
 * every value in it is one the owner approved. Ready to paste into the site's
 * <head>.
 */
import { DAYS, dayName, type FactSheet } from "../accuracy/factsheet.js";

export function e164(phone: string): string {
  const d = phone.replace(/\D/g, "").slice(-10);
  return `+1-${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

export function restaurantJsonLd(sheet: FactSheet, extra: { sameAs?: string[] } = {}): Record<string, unknown> {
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
  if (f.menu.vegetarian_options) ld.servesCuisine = [sheet.cuisine, "Vegetarian options"].filter(Boolean);
  if (f.accessibility.wheelchair) {
    ld.amenityFeature = [{ "@type": "LocationFeatureSpecification", name: "Wheelchair accessible", value: true }];
  }
  return ld;
}

/** The <script> tag to paste into the website. */
export function jsonLdScriptTag(ld: Record<string, unknown>): string {
  return `<script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n</script>`;
}

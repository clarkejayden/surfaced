/**
 * Made-up business and fact sheet for tests and for building 2b before the
 * partner business is picked. Not a real venue; replace with the partner's
 * confirmed sheet for the demo.
 */
import { DAYS, type FactSheet, type FactSourceReading } from "../accuracy/factsheet.js";
import type { Business } from "../shared/types.js";

export const demoBusiness: Business = {
  id: "harbor_test_kitchen",
  name: "Harbor Test Kitchen",
  aliases: ["Harbor Kitchen"],
  domains: ["harbortestkitchen.example"],
};

export const demoRival: Business = {
  id: "rival_tavern",
  name: "Rival Tavern",
  aliases: [],
  domains: ["rivaltavern.example"],
};

const open = (o: string, c: string) => ({ closed: false as const, open: o, close: c });

export const demoFactSheet: FactSheet = {
  business_id: demoBusiness.id,
  name: demoBusiness.name,
  aliases: demoBusiness.aliases,
  area_name: "the Meatpacking District",
  website: "https://harbortestkitchen.example",
  cuisine: "Seafood",
  facts: {
    address: { number: "100", street: "Example Street", city: "New York", region: "NY", postal_code: "10014" },
    phone: "(212) 555-0142",
    hours: {
      mon: { closed: true },
      tue: open("17:00", "23:00"),
      wed: open("17:00", "23:00"),
      thu: open("17:00", "23:00"),
      fri: open("17:00", "00:00"),
      sat: open("12:00", "00:00"),
      sun: open("12:00", "22:00"),
    },
    price: { typical_main_usd: [28, 42], bands: { $$: [15, 30], $$$: [30, 60] } },
    reservations: { accepts: true, channels: ["resy", "phone"] },
    menu: { vegetarian_options: true },
    accessibility: { wheelchair: true },
  },
  confirmed_at: "2026-12-12T00:00:00Z",
};

/** Three source readings with one deliberate disagreement (Friday close on Yelp). */
export const demoReadings: FactSourceReading[] = [
  {
    source: "own_site",
    url: "https://harbortestkitchen.example",
    fetched_at: "2026-12-12T00:00:00Z",
    facts: { address: demoFactSheet.facts.address, phone: "212-555-0142", hours: demoFactSheet.facts.hours },
  },
  {
    source: "google_business_profile",
    url: "https://maps.google.com/?cid=0",
    fetched_at: "2026-12-12T00:00:00Z",
    facts: { phone: "+1 212 555 0142", hours: demoFactSheet.facts.hours, accessibility: { wheelchair: true } },
  },
  {
    source: "yelp",
    url: "https://www.yelp.com/biz/harbor-test-kitchen",
    fetched_at: "2026-12-12T00:00:00Z",
    facts: {
      hours: Object.fromEntries(
        DAYS.map((d) => [d, d === "fri" ? open("17:00", "23:00") : demoFactSheet.facts.hours[d]]),
      ) as FactSheet["facts"]["hours"],
      reservations: { accepts: true, channels: ["resy"] },
    },
  },
];

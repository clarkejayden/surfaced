/**
 * What a live check runs on. "restaurant" is the original path: the restaurant
 * prompt grid near the venue, the business found on Google Maps, nearby
 * restaurants and bars as rivals. "quad" is the partner business, an online
 * service: its own prompt grid at Columbia, Quad as a fixed business with the
 * stricter "quad" name rule, and rivals only from what the answers name.
 * "experience" is for group experiences and attractions (escape rooms, game
 * venues, immersive shows): its own grid searched from DUMBO, Brooklyn, the
 * business found on Google Maps, nearby attractions as rivals.
 */
import restaurantGrid from "../../prompts/prompts.json" with { type: "json" };
import quadGrid from "../../prompts/prompts_quad.json" with { type: "json" };
import experienceGrid from "../../prompts/prompts_experience.json" with { type: "json" };
import { normalize } from "../scoring/match.js";
import { QUAD } from "../shared/quad.js";
import type { Business, Prompt } from "../shared/types.js";

export type ProfileId = "restaurant" | "quad" | "experience";

export interface GridArea {
  short: string;
  api_location: string;
  api_coordinates: { latitude: number; longitude: number; radius_m?: number };
}

export interface Profile {
  id: ProfileId;
  prompts: Prompt[];
  area: GridArea;
  /** A known business: skip the Google Maps lookup and use this one. */
  business?: Business;
  /** Google Maps searches for rivals near the area. Empty: rivals come only from the answers. */
  competitorQueries: string[];
}

type Grid = { area: GridArea; prompts: Prompt[] };

export const PROFILES: Record<ProfileId, Profile> = {
  restaurant: {
    id: "restaurant",
    prompts: (restaurantGrid as unknown as Grid).prompts,
    area: (restaurantGrid as unknown as Grid).area,
    competitorQueries: ["restaurants", "bars"],
  },
  quad: {
    id: "quad",
    prompts: (quadGrid as unknown as Grid).prompts,
    area: (quadGrid as unknown as Grid).area,
    business: QUAD,
    competitorQueries: [],
  },
  experience: {
    id: "experience",
    prompts: (experienceGrid as unknown as Grid).prompts,
    area: (experienceGrid as unknown as Grid).area,
    competitorQueries: ["things to do", "escape rooms", "activities"],
  },
};

export const isProfileId = (s: unknown): s is ProfileId => typeof s === "string" && s in PROFILES;

/** The explicit profile when given; otherwise "quad" when the name typed is Quad's, else "restaurant". */
export function profileFor(business: string, explicit?: ProfileId): Profile {
  if (explicit) return PROFILES[explicit];
  const typed = normalize(business);
  const quadNames = [QUAD.name, ...QUAD.aliases].map(normalize);
  return PROFILES[quadNames.includes(typed) ? "quad" : "restaurant"];
}

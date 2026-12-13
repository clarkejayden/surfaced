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

/**
 * Questions and an area written for one business by the agent that identifies
 * it (src/pipeline/identify.ts): a slice shop in Greenwich Village gets asked
 * about slices there, not about date night in the Meatpacking District. Kept on
 * the report and the weekly watch so re-checks ask the same questions.
 */
export interface CustomGrid {
  area: GridArea;
  prompts: Prompt[];
  competitorQueries: string[];
}

/** The profile with the business's own questions, area and rival searches, when it has them. */
export function withGrid(p: Profile, g?: CustomGrid): Profile {
  return g ? { ...p, area: g.area, prompts: g.prompts, competitorQueries: g.competitorQueries.length ? g.competitorQueries : p.competitorQueries } : p;
}

/** A grid from outside (a request body, a stored watch), checked and capped; undefined when it isn't one. */
export function parseGrid(x: unknown): CustomGrid | undefined {
  const g = x as Partial<CustomGrid> | undefined;
  const a = g?.area;
  if (!a || typeof a.short !== "string" || typeof a.api_location !== "string") return undefined;
  const { latitude, longitude } = a.api_coordinates ?? ({} as GridArea["api_coordinates"]);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  const prompts = (Array.isArray(g.prompts) ? g.prompts : [])
    .filter((q): q is Prompt => typeof q?.id === "string" && typeof q.text === "string" && q.text.trim().length > 0 && q.text.length <= 300)
    .slice(0, 12)
    .map((q) => ({ ...q, intent: String(q.intent ?? "other").slice(0, 60), fast_mode: q.fast_mode !== false }));
  if (prompts.length < 3) return undefined;
  const competitorQueries = (Array.isArray(g.competitorQueries) ? g.competitorQueries : []).filter((q) => typeof q === "string").slice(0, 3);
  return {
    area: { short: a.short.slice(0, 80), api_location: a.api_location.slice(0, 120), api_coordinates: { latitude, longitude, radius_m: a.api_coordinates.radius_m ?? 1500 } },
    prompts,
    competitorQueries,
  };
}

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

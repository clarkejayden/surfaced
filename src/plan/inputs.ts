/**
 * Businesses with confirmed inputs: the frozen source set the simulator reads,
 * the fact sheet draft and the owner's corrections. Kept apart from plan.ts so
 * a live check can use a business's facts without loading the simulator.
 */
import type { Facts } from "../accuracy/factsheet.js";
import pastisBusinesses from "./data/pastis/businesses.json" with { type: "json" };
import pastisDraft from "./data/pastis/facts-draft.json" with { type: "json" };
import pastisFrozen from "./data/pastis/frozen.json" with { type: "json" };
import pastisPrompts from "./data/pastis/prompts.json" with { type: "json" };


export interface PlanInputs {
  /**
   * The frozen-set inputs, bundled with the code rather than read from cache/
   * at runtime: shipping cache/real's sub-folders via includedFiles kept Netlify
   * Server from starting.
   */
  data: { prompts: unknown; businesses: unknown; frozen: unknown; draft: unknown };
  /** Facts the draft is missing, with where they came from. */
  corrections: Partial<Facts>;
  /** Facts nobody has verified yet: the owner must confirm them before publishing. */
  unverified: string[];
}

/** Businesses with a frozen source set. Add one here once 2a has frozen its sources. */
export const PLAN_INPUTS: Record<string, PlanInputs> = {
  pastis: {
    data: { prompts: pastisPrompts, businesses: pastisBusinesses, frozen: pastisFrozen, draft: pastisDraft },
    corrections: {
      // eval/businesses/pastis/business.json: mains from pastisnyc.com's menu.
      price: { typical_main_usd: [28, 46], bands: { $$$: [31, 50] } },
      // Only the stale OpenTable page (old location) states wheelchair access.
      accessibility: { wheelchair: true },
    },
    unverified: ["Wheelchair access", "Typical main course price"],
  },
};

/**
 * Quad's "where to get mentioned" list from its 50 approved questions.
 *
 *   STRING_KEY_VIA_PROXY=1 npx tsx src/eval/quad-mentions.ts
 *
 * A thin wrapper over src/eval/mentions-list.ts for cache/exports/quad, pinned to
 * Columbia (the geography 2a's ordinary capture uses, and Quad's raw.json location).
 * Writes cache/exports/quad/2b/mentions.json and prints the top of the list.
 */
import type { Where } from "../engines/string.js";
import { mentionsList } from "./mentions-list.js";

export const COLUMBIA: Where = {
  location: "Columbia University, New York, NY",
  coordinates: { latitude: 40.8075, longitude: -73.9626, radius: 1000 },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  mentionsList("cache/exports/quad", COLUMBIA).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

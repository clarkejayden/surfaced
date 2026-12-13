/**
 * Quad (joinquad.ai), the partner business, as the matcher sees it.
 *
 * "Quad" is also an ordinary campus word (Columbia's and Barnard's quads, Barnard's
 * first-year dorms called the Quad) and the name of unrelated apps, so the bare
 * word counts only in context. The domains and "joinquad" always count.
 * Fact sheet: eval/businesses/quad/business.json. Prompt grid: prompts/grid_quad.json.
 */
import type { Business } from "./types.js";

export const QUAD: Business = {
  id: "quad",
  name: "Quad",
  aliases: ["joinquad", "joinquad.ai", "join-quad.com", "join quad"],
  domains: ["joinquad.ai", "join-quad.com"],
  ambiguous: {
    names: ["Quad"],
    context: [
      "app", "apps", "website", "site", "web app", "platform", "startup", "tool",
      "ai advisor", "college advisor", "built by students", "student-built", "student-founded",
      "club events", "club directory", "events this week", "application deadlines",
    ],
    strong_after: ["app", "website", "platform"],
    exclude_before: ["the", "a", "barnard's", "barnard", "columbia's", "campus", "main", "south", "north", "east", "west", "residential", "first-year"],
    exclude_after: ["dorm", "dorms", "residence", "residences", "hall", "halls", "lawn", "housing", "building", "buildings"],
    exclude_near: ["college unfiltered", "unfiltered", "quadpay", "quad education", "quad cities", "quad core", "quad bike", "quadriceps", "quads"],
    window: 100,
  },
};

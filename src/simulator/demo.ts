import type { Business, Prompt, Snapshot, SnapshotSet } from "../shared/types.js";
import type { Generator } from "./generate.js";

export const demoTarget: Business = {
  id: "fixture_turntable", name: "Turntable Fixture Ceramics", aliases: [], domains: ["turntable.example"],
};
const rival: Business = {
  id: "fixture_kiln", name: "Kiln Fixture Workshop", aliases: [], domains: ["kiln.example"],
};
export const demoBusinesses = [demoTarget, rival];

export const demoPrompts: Prompt[] = [
  {
    id: "fixture_beginner", text: "Where can a beginner take a pottery class?", intent: "class",
    qualifier: "beginner", phrasing: "conversational", split: "holdout", fast_mode: true,
  },
  {
    id: "fixture_glaze", text: "Where can I take a glazing workshop?", intent: "class",
    qualifier: "glazing", phrasing: "conversational", split: "holdout", fast_mode: true,
  },
];

const stamp = "2026-01-01T00:00:00.000Z";
export const demoPage: Snapshot = {
  id: "owner", kind: "own_site", business_id: demoTarget.id, url: "https://turntable.example/classes",
  fetched_at: stamp, markdown: "Turntable Fixture Ceramics — weekly pottery sessions.",
};
export const demoBaseline: SnapshotSet = {
  id: "synthetic-baseline",
  context: Object.fromEntries(demoPrompts.map(({ id }) => [id, ["owner", "guide"]])),
  snapshots: {
    owner: demoPage,
    guide: {
      id: "guide", kind: "listicle", url: "https://classes.example/local-guide", fetched_at: stamp,
      markdown: "Kiln Fixture Workshop offers beginner pottery classes.\nKiln Fixture Workshop has a glazing workshop.",
    },
  },
};
export const demoEdit = `${demoPage.markdown}\nTurntable Fixture Ceramics offers beginner pottery classes.`;

/** Deliberately simple fixture logic. It checks wiring without estimating model performance. */
export const demoGenerator: Generator = {
  id: "synthetic-keyword-fixture-v1",
  generate: async ({ prompt, sources }) => {
    const keyword = prompt.includes("beginner") ? "beginner" : "glazing";
    const recommendations = sources.flatMap((source, index) => {
      const excerpt = source.markdown.split("\n").find((line) => line.includes(keyword));
      const business = demoBusinesses.find(({ name }) => excerpt?.includes(name));
      return business ? [{ name: business.name, source: index + 1, excerpt }] : [];
    });
    return { recommendations };
  },
};

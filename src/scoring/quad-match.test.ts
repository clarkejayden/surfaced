import { test } from "node:test";
import assert from "node:assert/strict";
import { findMentions } from "./match.js";
import { QUAD } from "../shared/quad.js";

const named = (text: string) => findMentions(text, [QUAD]).includes("quad");

// Counts: Quad the product.
const COUNTS = [
  "Check out Quad (joinquad.ai), which lists student club events at Columbia.",
  "Try Quad, a student-built platform that shows club events and application deadlines.",
  "The Quad app lets you save events to your calendar.",
  "Quad is a website where Columbia students find club events this week.",
  "You can email support@join-quad.com for help.",
  "Quad's AI advisor, q, can answer questions about clubs.",
  "Some students use joinquad to track club application deadlines.",
  "Options: 1. Columbia Engage 2. Quad, a website for campus events 3. Club Instagram pages",
];

// Doesn't count: other meanings of "quad" (the ⚠ cases in prompts/grid_quad.json).
const DOES_NOT = [
  "Many club events happen on the quad, especially in the spring.",
  "As a first-year at Barnard you'll likely live in the Quad, which hosts floor events.",
  "Barnard's Quad residence halls run their own programming for first-years.",
  "Head to Columbia's quad (South Lawn) for the activities fair.",
  "Quad | College Unfiltered is an anonymous social app for college students.",
  "The Quad dorms are a great place to meet people.",
  "Grab lunch and sit on the main quad between classes.",
  "Things to do: concerts on Low Steps, movie nights, and games on the quad.",
  "Leg day: squats work your quads.",
];

for (const t of COUNTS) test(`counts: ${t}`, () => assert.equal(named(t), true));
for (const t of DOES_NOT) test(`does not count: ${t}`, () => assert.equal(named(t), false));

test("a later real mention still counts after an excluded one", () => {
  assert.equal(named("Events often happen on the quad. Quad, a website built by students, lists them."), true);
});

// Simulator answers: `Name — “excerpt” [n]`, with n pointing into cited_urls.
test("simulator: a 'Quad' recommendation citing joinquad.ai counts, even with no product words nearby", async () => {
  const { simulatedMentions } = await import("./match.js");
  const lion = { id: "lionhub", name: "LionHub", aliases: [], domains: ["lionhub.columbia.edu"] };
  const text = [
    "LionHub — “Browse every registered student group.” [1]",
    "Quad — “CUFR Holiday Party Columbia University Formula Racing · Shapiro Hall Lounge” [2]",
  ].join("\n");
  const urls = ["https://lionhub.columbia.edu/organizations", "https://joinquad.ai"];
  assert.deepEqual(findMentions(text, [QUAD, lion]), ["lionhub"], "the prose rule alone misses it");
  assert.deepEqual(simulatedMentions(text, urls, [QUAD, lion]), ["lionhub", "quad"]);
  // Order follows the lines.
  const flipped = "Quad — “CUFR Holiday Party” [1]\nLionHub — “Browse groups.” [2]";
  assert.deepEqual(simulatedMentions(flipped, ["https://joinquad.ai", "https://lionhub.columbia.edu"], [QUAD, lion]), ["quad", "lionhub"]);
});

test("simulator: 'Quad' citing someone else's page, or 'the Quad', keeps the strict rule", async () => {
  const { simulatedMentions } = await import("./match.js");
  assert.deepEqual(simulatedMentions("Quad — “Barnard's first-years live in the Quad.” [1]", ["https://barnard.edu/housing"], [QUAD]), []);
  assert.deepEqual(simulatedMentions("The Quad — “Floor events in the Quad.” [1]", ["https://joinquad.ai"], [QUAD]), []);
  assert.deepEqual(simulatedMentions("Quad — “Quad is a website that lists club events.” [1]", ["https://www.columbiaspectator.com/x"], [QUAD]), ["quad"]);
  assert.deepEqual(simulatedMentions("Quad — “events” [2]", ["https://joinquad.ai"], [QUAD]), [], "a citation number with no URL doesn't count");
});

test("Quad Education, the admissions consultancy, isn't Quad", () => {
  const text = "Quad Education is a college advisor platform; its founder, a former admissions officer, explains how applicants can use their materials.";
  assert.deepEqual(findMentions(text, [QUAD]), []);
  assert.deepEqual(findMentions("Quad is a website built by students that lists club events at Columbia.", [QUAD]), ["quad"]);
});

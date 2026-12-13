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

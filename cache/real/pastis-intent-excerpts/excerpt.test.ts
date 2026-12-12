import assert from "node:assert/strict";
import test from "node:test";
import { publisherProse, selectExcerpt } from "./excerpt.js";

const lead = "The restaurant has a long and carefully described dining room facing the street.";
const lunch = "Lunch near Chelsea includes sandwiches, vegetable plates and a set menu for weekdays.";
const dinner = "Dinner brings groups together for dishes served family style around a large central table.";

test("retains a lead and picks deep matching prose despite navigation and duplicate lines", () => {
  const markdown = ["---", "title: untrusted", "---", "# Venue title", "[Links](https://example.test)",
    lead, dinner, "Sign up for the newsletter to follow all of the latest breaking news.",
    ...Array<string>(14).fill(dinner), lunch].join("\n");
  assert.deepEqual(selectExcerpt("Where is lunch near Chelsea?", markdown, lead.length + lunch.length + 1),
    [{ line: 6, part: 1, text: lead }, { line: 23, part: 1, text: lunch }]);
  assert.deepEqual(publisherProse(markdown).map(p => p.text), [lead, dinner, lunch]);
});

test("strips link destinations and excludes fenced text and link-only navigation", () => {
  const fenced = [lead, "```json", lunch, "```", "[Venue](https://example.test) [Lunch](https://example.test)",
    "For [dinner](https://example.test/private) this room has enough space for a large group."].join("\n");
  assert.deepEqual(publisherProse(fenced).map(p => p.text),
    [lead, "For dinner this room has enough space for a large group."]);
  assert.deepEqual(selectExcerpt("lunch", fenced, 0), []);
});

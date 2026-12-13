import assert from "node:assert/strict";
import { test } from "node:test";
import type { Activity } from "./activity.js";
import { gridFrom, identifyWithAgent, type MessagesClient, type Question } from "./identify.js";
import { parseGrid, PROFILES, withGrid } from "./profiles.js";

/** A fake Claude that plays back scripted turns and records what it was sent. */
function scripted(turns: Array<Array<{ type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown }>>) {
  const sent: unknown[] = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        create: async (params: { messages: unknown[] }) => {
          sent.push(structuredClone(params.messages));
          const content = (turns[i++] ?? []).map((b, k) => (b.type === "tool_use" ? { ...b, id: `tu_${i}_${k}` } : b));
          return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn" };
        },
      },
    },
  } as unknown as MessagesClient;
  return { client, sent };
}

test("the agent asks which location inside the check, then starts the check for the one picked", async () => {
  const { client, sent } = scripted([
    [
      { type: "text", text: "Beat The Bomb has two New York locations." },
      {
        type: "tool_use",
        name: "ask_owner",
        input: {
          question: "Which Beat The Bomb is yours?",
          why: "It has two locations in New York.",
          options: [
            { label: "Beat The Bomb Brooklyn", detail: "255 Water St, DUMBO" },
            { label: "Beat The Bomb Times Square", detail: "1501 Broadway" },
          ],
        },
      },
    ],
    [
      {
        type: "tool_use",
        name: "start_check",
        input: { name: "Beat The Bomb Brooklyn", website: "https://beatthebomb.com/brooklyn", kind: "experience", summary: "Beat The Bomb Brooklyn, the escape game at 255 Water St." },
      },
    ],
  ]);
  const notes: Activity[] = [];
  const asked: Question[] = [];
  const id = await identifyWithAgent({ business: "beat the bomb" }, { note: (_m, a) => notes.push(a), ask: async (q) => (asked.push(q), q.options[0]!.value) }, client);

  assert.deepEqual(id, { business: "Beat The Bomb Brooklyn", website: "https://beatthebomb.com/brooklyn", profile: "experience", grid: undefined });
  assert.equal(asked.length, 1);
  assert.equal(asked[0]!.title, "Which Beat The Bomb is yours?");
  assert.equal(asked[0]!.options.at(-1)!.label, "None of these", "the owner can always say none of these");
  // The owner's pick goes back to the agent as the tool result.
  assert.match(JSON.stringify(sent[1]), /The owner picked: Beat The Bomb Brooklyn/);
  // Its words and its decision show up as steps in the check.
  assert.deepEqual(
    notes.map((n) => n.kind === "agent" && n.text),
    ["Beat The Bomb has two New York locations.", "Beat The Bomb Brooklyn, the escape game at 255 Water St."],
  );
});

test("an agent that never settles fails, so the run can fall back to the Maps lookup", async () => {
  const { client } = scripted([[{ type: "text", text: "I'm not sure." }]]);
  await assert.rejects(identifyWithAgent({ business: "x" }, { note: () => {}, ask: async () => "" }, client), /didn't settle/);
});

test("the agent's area and questions become the check's grid", () => {
  const questions = Array.from({ length: 10 }, (_, i) => ({
    text: i < 5 ? `best pizza slice in Greenwich Village ${i}` : `I'm near Washington Square and want a really good slice of New York pizza, where should I go ${i}?`,
    intent: i % 2 ? "A quick slice" : "late-night pizza",
  }));
  const grid = gridFrom({ area_name: "Greenwich Village", area_latitude: 40.7336, area_longitude: -74.0027, questions, rival_searches: ["pizza", "slice shop"] });
  assert.ok(grid);
  assert.equal(grid.area.short, "in Greenwich Village");
  assert.equal(grid.area.api_location, "Greenwich Village, New York, NY");
  assert.equal(grid.prompts.length, 10);
  assert.ok(grid.prompts.every((p) => p.fast_mode), "every question runs in a quick check");
  assert.equal(grid.prompts[0]!.phrasing, "short");
  assert.equal(grid.prompts[9]!.phrasing, "conversational");
  assert.equal(grid.prompts[1]!.intent, "a quick slice");
  assert.deepEqual(grid.competitorQueries, ["pizza", "slice shop"]);

  const profile = withGrid(PROFILES.restaurant, grid);
  assert.equal(profile.id, "restaurant", "still a restaurant: the fact sheet still applies");
  assert.equal(profile.prompts, grid.prompts);
  assert.deepEqual(profile.competitorQueries, ["pizza", "slice shop"]);
});

test("a grid that doesn't hold up is dropped, so the profile's own questions run", () => {
  assert.equal(gridFrom({ area_name: "", questions: [] }), undefined);
  assert.equal(gridFrom({ area_name: "Soho", area_latitude: "x", area_longitude: 1, questions: [{ text: "a", intent: "b" }] }), undefined);
  assert.equal(parseGrid({ area: { short: "in Soho", api_location: "Soho", api_coordinates: { latitude: 1, longitude: 2 } }, prompts: [{ id: "q1", text: "hi" }] }), undefined, "too few questions");
});

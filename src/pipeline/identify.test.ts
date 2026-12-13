import assert from "node:assert/strict";
import { test } from "node:test";
import type { Activity } from "./activity.js";
import { identifyWithAgent, type MessagesClient, type Question } from "./identify.js";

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

  assert.deepEqual(id, { business: "Beat The Bomb Brooklyn", website: "https://beatthebomb.com/brooklyn", profile: "experience" });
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

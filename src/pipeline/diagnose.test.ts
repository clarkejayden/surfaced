import assert from "node:assert/strict";
import { test } from "node:test";
import { brief, diagnoseWithAgent, mentionsName, missedQuestions, presort, rulesDiagnosis, type DiagnoseInput } from "./diagnose.js";
import type { MessagesClient } from "./identify.js";

const business = { name: "Pastis", website: "https://pastisnyc.com", domains: [] };
const ans = (prompt_id: string, named_target: boolean, named: string[], urls: string[]) => ({ prompt_id, prompt: `q ${prompt_id}`, named_target, named, citations: urls.map((url) => ({ url })) });
const input: DiagnoseInput = {
  business,
  area: "Meatpacking District",
  answers: [
    ans("brunch", false, ["Cookshop", "Wildflower"], ["https://www.theinfatuation.com/new-york/guides/brunch", "https://cookshopny.com/menus", "https://www.reddit.com/r/FoodNYC/x"]),
    ans("brunch", false, ["Cookshop"], ["https://pastisnyc.com/menus"]),
    ans("bistro", true, ["Pastis", "Sirrah"], ["https://pastisnyc.com"]),
    ans("soup", false, ["La Bonne Soupe"], ["https://www.yelp.com/biz/la-bonne-soupe"]),
    ans("soup", true, ["Pastis"], []),
  ],
};

test("sources are sorted by what the owner can do about them, where plain code can tell", () => {
  assert.equal(presort("https://pastisnyc.com/menus", business), "yours");
  assert.equal(presort("https://www.yelp.com/biz/x", business), "reachable");
  assert.equal(presort("https://ny.eater.com/maps/best", business), "reachable", "subdomains count");
  assert.equal(presort("https://www.reddit.com/r/FoodNYC", business), "out_of_reach");
  assert.equal(presort("https://cookshopny.com", business), null, "a rival's site takes judgement");
  // Google's own links aren't sources.
  const withGoogle: DiagnoseInput = { ...input, answers: [ans("x", false, ["A"], ["https://www.google.com/search?q=x", "https://maps.google.com/?cid=1", "https://a.example"])] };
  assert.deepEqual(missedQuestions(withGoogle)[0]!.urls.map((u) => u.url), ["https://a.example"]);
});

test("missed questions are the ones most answers leave you out of, with who AI named and every page it cited", () => {
  const m = missedQuestions(input);
  assert.deepEqual(m.map((q) => q.question).sort(), ["q brunch", "q soup"], "soup is half: still missed");
  const brunch = m.find((q) => q.question === "q brunch")!;
  assert.deepEqual(brunch.picked, ["Cookshop", "Wildflower"]);
  assert.equal(brunch.urls.length, 4);
  assert.match(brief(input, m), /\[reachable\] https:\/\/www\.theinfatuation\.com/);
  assert.match(brief(input, m), /\[\?\] https:\/\/cookshopny\.com/);
});

test("without Claude, the plain sorting still says what's in reach and what isn't", () => {
  const dx = rulesDiagnosis(input);
  assert.equal(dx.by, "rules");
  assert.match(dx.summary, /2 questions/);
  assert.ok(dx.actions.some((a) => a.where === "theinfatuation.com"));
  assert.ok(dx.cant_fix.length, "reddit and the rival's site are out of reach");
});

test("the agent reads pages, then its report is folded into the questions", async () => {
  const read: string[] = [];
  let turn = 0;
  const client = {
    beta: {
      messages: {
        create: async () => {
          turn++;
          if (turn === 1) return { stop_reason: "tool_use", content: [{ type: "text", text: "The Infatuation's brunch guide drives this." }, { type: "tool_use", id: "t1", name: "read_webpage", input: { url: "https://www.theinfatuation.com/new-york/guides/brunch", looking_for: "whether Pastis is on the brunch guide" } }] };
          return {
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "t2",
                name: "report",
                input: {
                  summary: "Brunch guides leave you out.",
                  sources: [
                    { url: "https://www.theinfatuation.com/new-york/guides/brunch", kind: "reachable", mentions_you: false, note: "Lists 12 brunch spots; not Pastis." },
                    { url: "https://cookshopny.com/menus", kind: "out_of_reach", mentions_you: false, note: "A rival's menu." },
                  ],
                  cant_fix: ["Cookshop's own site."],
                  actions: [{ action: "Pitch The Infatuation's brunch guide", where: "theinfatuation.com", why: "Cited for brunch.", kind: "reachable" }],
                  closest: ["q soup"],
                },
              },
            ],
          };
        },
      },
    },
  } as unknown as MessagesClient;
  // read_webpage goes through String; stub it by intercepting fetch for this test.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string) => (read.push(String(u)), new Response("Best brunch: Cookshop, Wildflower", { headers: { "x-status-code": "200" } }))) as typeof fetch;
  try {
    const notes: string[] = [];
    const dx = await diagnoseWithAgent(input, (m) => notes.push(m), client);
    assert.equal(dx.by, "agent");
    assert.equal(dx.summary, "Brunch guides leave you out.");
    const brunch = dx.questions.find((q) => q.question === "q brunch")!;
    const inf = brunch.sources.find((s) => s.domain === "theinfatuation.com")!;
    assert.deepEqual([inf.kind, inf.mentions_you], ["reachable", false]);
    assert.equal(brunch.sources.find((s) => s.domain === "cookshopny.com")!.kind, "out_of_reach");
    assert.equal(brunch.sources.find((s) => s.domain === "pastisnyc.com")!.kind, "yours", "not in the report: plain-code kind kept");
    assert.ok(notes.some((n) => /Infatuation/.test(n)));
    assert.ok(notes.includes("theinfatuation.com doesn't mention Pastis."), "every read ends in a line saying whether the page mentions you");
    assert.ok(notes.includes("Reading theinfatuation.com: whether Pastis is on the brunch guide"), "what the agent reads a page for goes with the read");
    assert.equal(read.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a page mentions the business whatever its case, punctuation or quotes, but not inside another word", () => {
  assert.ok(mentionsName("Best brunch: PASTIS, Balthazar", "Pastis"));
  assert.ok(mentionsName("Try JOE’S PIZZA on Carmine", "Joe's Pizza"));
  assert.ok(!mentionsName("Pastisserie Lune", "Pastis"));
  assert.ok(!mentionsName("anything", ""));
});

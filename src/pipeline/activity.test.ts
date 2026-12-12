import assert from "node:assert/strict";
import { test } from "node:test";
import { answerActivity, pickQuote, sourcesOf } from "./activity.js";

test("sourcesOf keeps one entry per domain, in citation order, without www", () => {
  const s = sourcesOf([
    { url: "https://www.yelp.com/biz/a", title: "Yelp A" },
    { url: "https://theinfatuation.com/x" },
    { url: "https://yelp.com/biz/b" },
    { url: "not a url" },
  ]);
  assert.deepEqual(s.map((x) => x.domain), ["yelp.com", "theinfatuation.com"]);
});

test("pickQuote prefers the sentence naming the target, and strips markdown", () => {
  const text = "**Balthazar** is a classic. For a quieter night, [Pastis](https://pastisnyc.com) has a great terrace. Book ahead.";
  assert.equal(pickQuote(text, "Pastis", ["Balthazar"]), "For a quieter night, Pastis has a great terrace.");
});

test("pickQuote falls back to a sentence naming a rival, and caps length", () => {
  const text = `Try Balthazar ${"for brunch ".repeat(40)}. Nothing else.`;
  const q = pickQuote(text, "Pastis", ["Balthazar"], 60)!;
  assert.ok(q.startsWith("Try Balthazar") && q.endsWith("…") && q.length === 60);
  assert.equal(pickQuote("No names here.", "Pastis", ["Balthazar"]), undefined);
});

test("answerActivity caps names and sources and flags the target", () => {
  const a = answerActivity({
    engine: "google_ai_mode",
    query: "brunch",
    text: "Pastis is good.",
    citations: ["a", "b", "c", "d", "e", "f"].map((d) => ({ url: `https://${d}.com` })),
    named: ["A", "B", "Pastis", "C", "D", "E", "F"],
    target: "Pastis",
    done: 1,
    of: 4,
  });
  assert.equal(a.kind, "answer");
  if (a.kind !== "answer") return;
  assert.equal(a.named_target, true);
  assert.equal(a.named.length, 5);
  assert.equal(a.more_named, 2);
  assert.equal(a.sources.length, 4);
  assert.equal(a.more_sources, 2);
  assert.equal(a.quote, "Pastis is good.");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { findMentions, urlBelongsTo } from "./match.js";
import { scoreVisibility } from "./score.js";
import type { AnswerRecord, Business } from "../shared/types.js";

const target: Business = {
  id: "da_capo",
  name: "Da Capo",
  aliases: ["Da Capo Ristorante"],
  domains: ["dacapony.com"],
};
const rival: Business = { id: "rival", name: "Rival Bar", aliases: [], domains: ["rival.com"] };

test("findMentions matches aliases in first-mention order", () => {
  const text = "Try Rival Bar, or for Italian, Da Capo Ristorante. Capo alone is not a name.";
  assert.deepEqual(findMentions(text, [target, rival]), ["rival", "da_capo"]);
});

test("findMentions ignores partial words", () => {
  assert.deepEqual(findMentions("The Da Caponata special", [target]), []);
});

test("urlBelongsTo accepts subdomains, rejects lookalikes", () => {
  assert.equal(urlBelongsTo("https://www.dacapony.com/menu", target), true);
  assert.equal(urlBelongsTo("https://notdacapony.com", target), false);
});

const rec = (over: Partial<AnswerRecord>): AnswerRecord => ({
  prompt: "p1",
  engine: "chatgpt",
  run: 0,
  businesses_mentioned_in_order: [],
  cited_urls: [],
  raw_text: "",
  status: "ok",
  source: "real",
  created_at: "2026-12-12T00:00:00Z",
  ...over,
});

test("scoreVisibility: errors are counted but never scored as losses", () => {
  const report = scoreVisibility(
    [
      rec({ businesses_mentioned_in_order: ["rival", "da_capo"], cited_urls: ["https://dacapony.com"] }),
      rec({ businesses_mentioned_in_order: ["rival"] }),
      rec({ status: "error", error: "timeout" }),
      rec({ engine: "google_ai_mode", status: "no_answer" }),
    ],
    target,
  );
  assert.deepEqual(report.mention, { count: 1, of: 2, rate: 0.5 });
  assert.equal(report.headline_text, "Named in 1 of 2 answers (50.0%)");
  assert.equal(report.average_rank, 2);
  assert.deepEqual(report.citation, { count: 1, of: 2, rate: 0.5 });
  assert.deepEqual(report.share_of_voice, { count: 1, of: 3, rate: 1 / 3 });
  assert.deepEqual(report.rows, { total: 4, scored: 2, error: 1, no_answer: 1 });
  assert.equal(report.by_engine.google_ai_mode?.mention.rate, null);
  assert.deepEqual(report.ladder.map((l) => l.business_id), ["rival", "da_capo"]);
});

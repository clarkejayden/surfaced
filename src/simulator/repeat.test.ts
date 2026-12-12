import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnswerRecord } from "../shared/types.js";
import { forecastRepeat, type RepeatAudit, type RepeatScope } from "./repeat.js";

const scope: RepeatScope = {
  area: "Meatpacking, en", training_pool: "restaurant discovery",
  venue_ids: ["pastis"], mention_definition: "text_only",
};
const target = { id: "target", text: "where to eat", intent: "dinner" };
const alias = { ...target, id: "target-alias" };
const other = { id: "other", text: "where to go with friends", intent: "dinner" };
const lunch = { id: "lunch", text: "where to go for lunch", intent: "lunch" };

function row(prompt: string, mentions: string[] = [], overrides: Partial<AnswerRecord> = {}): AnswerRecord {
  return {
    prompt, engine: "google_ai_mode", run: 0, status: "ok", source: "real",
    created_at: "2026-12-12T04:00:00Z", raw_text: "Some answer", cited_urls: [],
    businesses_mentioned_in_order: mentions, ...overrides,
  };
}

test("uses only scorable exact answers and pools historical batches by distinct question text", () => {
  const exact: RepeatAudit = { id: "latest", prompts: [target, other], records: [
    row(target.id), row(target.id, ["pastis"], { run: 2, status: "error" }),
    row(target.id, ["pastis"], { engine: "chatgpt" }),
  ] };
  const history: RepeatAudit[] = [
    { id: "first", prompts: [alias, other, lunch], records: [
      row(alias.id, ["pastis"]), row(other.id, ["pastis", "pastis"]), row(lunch.id),
    ] },
    { id: "second", prompts: [other], records: [
      row(other.id, [], { created_at: "2026-12-12T05:00:00Z" }),
    ] },
  ];
  const [repeat, fallback] = forecastRepeat({ scope, exact, history }).forecasts;
  assert.deepEqual(repeat!.exact, { recorded: 2, scorable: 1, mentions: 0 });
  assert.deepEqual(repeat!.prior, { probability: 0.375, other_questions: 2, same_intent_questions: 1, pseudo_answers: 2 });
  assert.equal(repeat!.status, "repeat_forecast");
  assert.equal(repeat!.probability, 0.25);
  assert.deepEqual(fallback!.exact, { recorded: 0, scorable: 0, mentions: 0 });
  assert.equal(fallback!.status, "history_only");
  assert.equal(fallback!.probability, 0.75);
});

test("distinguishes an absent prior from a genuine zero from one other question", () => {
  const exact = { id: "latest", prompts: [target], records: [row(target.id)] };
  const [missing] = forecastRepeat({ scope, exact, history: [exact] }).forecasts;
  assert.equal(missing!.status, "insufficient_data");
  assert.equal(missing!.prior, null);
  assert.equal(missing!.probability, null);
  const [zero] = forecastRepeat({ scope, exact, history: [{ id: "older", prompts: [other], records: [row(other.id)] }] }).forecasts;
  assert.equal(zero!.status, "repeat_forecast");
  assert.equal(zero!.prior!.other_questions, 1);
  assert.equal(zero!.probability, 0);
});

test("rejects changed IDs, duplicate text in one batch and copied historical observations under aliases", () => {
  const exact = { id: "latest", prompts: [target], records: [row(target.id)] };
  const aliased = { id: "older", prompts: [alias], records: [row(alias.id)] };
  assert.throws(() => forecastRepeat({ scope, exact, history: [
    { ...exact, prompts: [{ ...target, text: "where to drink" }] },
  ] }), /changed text/);
  assert.throws(() => forecastRepeat({ scope, exact, history: [
    { ...aliased, prompts: [target, alias] },
  ] }), /Duplicate question text/);
  assert.throws(() => forecastRepeat({ scope, exact, history: [exact, aliased] }), /Duplicate Google observation/);
  assert.throws(() => forecastRepeat({ scope, exact, history: [exact, exact] }), /only once in history/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Business, Prompt } from "../shared/types.js";
import { borrow } from "./borrow-answers.js";

const spot = { prompt_id: "x", location: "Meatpacking District, New York, NY", coordinates: { latitude: 40.7406, longitude: -74.008, radius: 1000 } };
const row = (prompt_id: string, over: object = {}) => ({ ...spot, prompt_id, target_id: "pastis", target_name: "Pastis", ...over });
const santina = { id: "santina", name: "Santina", aliases: [], domains: ["santinanyc.com"] } as Business;
const prompts = [{ id: "a" }, { id: "b" }] as Prompt[];

test("keeps the target's questions only, relabelled for the target", () => {
  const out = borrow([row("a"), row("b"), row("c"), row("a")], prompts, santina, spot);
  assert.deepEqual(out.map((r) => r.prompt_id), ["a", "b", "a"]);
  assert.ok(out.every((r) => r.target_id === "santina" && r.target_name === "Santina"));
});

test("refuses answers from another spot, or a source missing a question", () => {
  assert.throws(() => borrow([row("a"), row("b", { location: "DUMBO, Brooklyn, NY" })], prompts, santina, spot), /different spot/);
  assert.throws(() => borrow([row("a")], prompts, santina, spot), /no answers to b/);
});

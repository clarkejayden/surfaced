import assert from "node:assert/strict";
import { test } from "node:test";
import { answerCacheKey } from "../engines/index.js";
import { seedEntries } from "./repeat-runs.js";

const where = { location: "DUMBO, Brooklyn, NY", coordinates: { latitude: 40.7033, longitude: -73.9893, radius: 1500 } };
const row = (over: object = {}) => ({
  target_id: "btb", area: "DUMBO", ...where, prompt_id: "p1", engine: "google_ai_mode" as const, query: "fun group activities in Brooklyn",
  run: 0, status: "ok", fetched_at: "2026-12-13T00:35:01Z", answer_text: "Try Beat The Bomb.", citations: [{ url: "https://a.com" }], place_cards: [{ name: "Beat The Bomb" }], ...over,
});

test("a batch's answers seed the cache under the key a plain ask looks up", () => {
  const [e] = seedEntries([row()]);
  assert.deepEqual(e!.key, answerCacheKey("google_ai_mode", "fun group activities in Brooklyn", where, 0));
  assert.equal(e!.value.text, "Try Beat The Bomb.");
  assert.deepEqual(e!.value.places, [{ name: "Beat The Bomb" }]);
  assert.equal(e!.value.fetched_at, "2026-12-13T00:35:01Z");
});

test("errors and empty answers aren't seeded, so they're asked again", () => {
  assert.equal(seedEntries([row({ status: "error", error: "timeout" }), row({ answer_text: "  " })]).length, 0);
});

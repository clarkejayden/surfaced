import assert from "node:assert/strict";
import { test } from "node:test";
import type { CustomGrid } from "./profiles.js";
import { savedGrid } from "./run.js";

const grid = { area: { short: "in Greenwich Village", api_location: "Greenwich Village, New York, NY", api_coordinates: { latitude: 40.73, longitude: -74.0 } }, prompts: [], competitorQueries: [] } as CustomGrid;

test("a business checked before gets its saved questions back, by any name it goes by", async () => {
  const asked: string[] = [];
  const watches: Record<string, { grid?: CustomGrid }> = { joes_pizza: { grid } };
  const lookup = async (id: string) => (asked.push(id), watches[id] ?? null);
  // The agent's name for it, then what the owner typed.
  assert.equal(await savedGrid(["Joe's Pizza", "joes pizza"], lookup), grid);
  assert.deepEqual(asked, ["joes_pizza"], "same id looked up once");
  // Never checked: the agent's new questions are used.
  assert.equal(await savedGrid(["Lucali"], lookup), undefined);
  // A watch from before questions were saved: nothing to reuse.
  watches.pastis = {};
  assert.equal(await savedGrid(["Pastis"], lookup), undefined);
});

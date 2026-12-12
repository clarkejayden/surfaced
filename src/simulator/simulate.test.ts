import { test } from "node:test";
import assert from "node:assert/strict";
import { seededShuffle, withEditedSnapshot } from "./simulate.js";
import type { SnapshotSet } from "../shared/types.js";

test("seededShuffle is deterministic per seed and keeps every item", () => {
  const items = ["a", "b", "c", "d", "e"];
  assert.deepEqual(seededShuffle(items, 7), seededShuffle(items, 7));
  assert.deepEqual([...seededShuffle(items, 7)].sort(), items);
});

test("withEditedSnapshot swaps only the changed page", () => {
  const snap = (id: string) => ({ id, url: `https://${id}.com`, kind: "other" as const, fetched_at: "", markdown: id });
  const set: SnapshotSet = {
    id: "before",
    context: { p1: ["own", "rival"], p2: ["rival"] },
    snapshots: { own: snap("own"), rival: snap("rival") },
  };
  const after = withEditedSnapshot(set, set.snapshots.own!, "new text", "after");
  assert.deepEqual(after.context, { p1: ["own~edit", "rival"], p2: ["rival"] });
  assert.equal(after.snapshots["own~edit"]!.markdown, "new text");
  assert.equal(set.snapshots.own!.markdown, "own"); // original untouched
});

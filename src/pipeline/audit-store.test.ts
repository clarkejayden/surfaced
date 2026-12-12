import assert from "node:assert/strict";
import { test } from "node:test";
import { batchKey, isBatchKey } from "./audit-store.js";

test("batch keys are two safe path segments", () => {
  const key = batchKey("pastis", "2026-12-12T20:15:03.123Z");
  assert.equal(key, "pastis/2026-12-12T20-15-03-123Z");
  assert.ok(isBatchKey(key));
  for (const bad of ["pastis", "../etc/passwd", "pastis/../x", "pastis/2026/12", "a b/2026"]) assert.equal(isBatchKey(bad), false, bad);
});

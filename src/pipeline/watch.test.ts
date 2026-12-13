import assert from "node:assert/strict";
import { test } from "node:test";
import { claimDue, ensureWatch, getWatch, MAX_WATCHES, nextRunAt, RUN_PER_HOUR, setWatch } from "./watch.js";

test("next run: the chosen weekday and hour in New York", () => {
  // Saturday 12 Dec 2026, 17:00 New York -> Friday 18 Dec, 9am New York (14:00 UTC).
  assert.equal(nextRunAt(5, 9, new Date("2026-12-12T22:00:00Z")).toISOString(), "2026-12-18T14:00:00.000Z");
  // Monday 7pm New York.
  assert.equal(nextRunAt(1, 19, new Date("2026-12-12T22:00:00Z")).toISOString(), "2026-12-15T00:00:00.000Z");
});

test("a business is watched weekly by default after its first check, and the owner can change it", async () => {
  const w = (await ensureWatch("pastis_t", "Pastis", "https://pastisnyc.com"))!;
  assert.equal(w.weekly, true);
  assert.deepEqual([w.day, w.hour], [5, 9]);
  assert.equal(await ensureWatch("pastis_t", "Pastis"), null, "never overwrites an existing watch");
  const moved = (await setWatch("pastis_t", { day: 2, hour: 18 }))!;
  assert.deepEqual([moved.day, moved.hour, moved.weekly, moved.website], [2, 18, true, "https://pastisnyc.com"]);
  assert.equal((await setWatch("pastis_t", { weekly: false }))!.weekly, false);
  assert.equal(await setWatch("never_checked", { weekly: true }), null, "needs the business name");
});

test("due watches start once, at most a few per hour, then move to next week", async () => {
  for (let i = 0; i < RUN_PER_HOUR + 2; i++) await setWatch(`due_${i}`, { weekly: true, business_name: `Place ${i}` });
  const later = new Date(Date.now() + 8 * 24 * 3600 * 1000);
  const first = await claimDue(later);
  assert.equal(first.length, RUN_PER_HOUR);
  const again = await claimDue(later);
  assert.ok(again.every((w) => !first.some((f) => f.business_id === w.business_id)), "a claimed watch isn't started twice");
  const w = (await getWatch(first[0]!.business_id))!;
  assert.ok(new Date(w.next_run) > later && w.last_run === later.toISOString());
});

test("auto-watching stops at the cap", async () => {
  for (let i = 0; i < MAX_WATCHES; i++) await setWatch(`cap_${i}`, { weekly: true, business_name: `Cap ${i}` });
  assert.equal(await ensureWatch("one_too_many", "One too many"), null);
});

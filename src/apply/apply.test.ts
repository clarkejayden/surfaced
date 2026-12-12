import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFix, ApplyError, checkApply, listApplied, renderDemoSite, undoApply, unverifiedIn } from "./apply.js";

const fix = { fix_id: "late_hours", title: "Say you're open late", text: "Open until midnight Friday and Saturday.", confirmed: true };

test("only sites we host can be published to", () => {
  assert.throws(() => checkApply("pastis", fix), (e: unknown) => e instanceof ApplyError && e.status === 403);
  assert.equal(checkApply("harbor_test_kitchen", fix).fix_id, "late_hours");
});

test("the owner must confirm the facts first", () => {
  assert.throws(() => checkApply("harbor_test_kitchen", { ...fix, confirmed: false }), (e: unknown) => e instanceof ApplyError && e.status === 409);
});

test("claims nobody has verified are caught", () => {
  assert.deepEqual(unverifiedIn("pastis", "Yes, it is wheelchair accessible. Mains are $28 to $46."), ["Wheelchair access", "Typical main course price"]);
  assert.deepEqual(unverifiedIn("pastis", "Open until midnight on Fridays."), []);
});

test("an applied fix shows on the demo page, structured data in the head, and can be undone", async () => {
  await undoApply("harbor_test_kitchen");
  await applyFix("harbor_test_kitchen", {
    fix_id: "faq",
    title: "FAQ",
    text: 'Open late.\n\n<script type="application/ld+json">{"@type":"Restaurant"}</script>',
  });
  const page = renderDemoSite("harbor_test_kitchen", await listApplied("harbor_test_kitchen"))!;
  assert.match(page, /<p>Open late\.<\/p>/);
  assert.match(page, /<head>[\s\S]*application\/ld\+json">\{"@type":"Restaurant"\}<\/script>[\s\S]*<\/head>/);
  assert.match(page, /noindex/);
  assert.equal((await undoApply("harbor_test_kitchen", "faq")).length, 0);
  assert.equal(renderDemoSite("pastis", []), undefined);
});

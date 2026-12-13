import assert from "node:assert/strict";
import { test } from "node:test";
import { ApplyError, checkFix, renderDemoSite, unverifiedIn } from "./apply.js";
import { previewHtml, snippetScript } from "../sites/inject.js";
import { createSite, DEMO_SITE_KEY, getSite, isSiteKey, markSeen, mayPublish, publicSite, publish, unpublish } from "../sites/sites.js";

const fix = { fix_id: "late_hours", title: "Say you're open late", text: "Open until midnight Friday and Saturday.", confirmed: true };

test("a fix needs the owner's confirmation, and no unverified claims", () => {
  assert.equal(checkFix("harbor_test_kitchen", fix).id, "late_hours");
  assert.throws(() => checkFix("harbor_test_kitchen", { ...fix, confirmed: false }), (e: unknown) => e instanceof ApplyError && e.status === 409);
  assert.throws(() => checkFix("pastis", { ...fix, text: "Wheelchair accessible." }), (e: unknown) => e instanceof ApplyError && /Wheelchair/.test(e.message));
  assert.deepEqual(unverifiedIn("pastis", "Open until midnight on Fridays."), []);
});

test("only the owner's token can publish; the demo site is open", async () => {
  const { site, owner_token } = await createSite("pastis", "Pastis");
  assert.ok(isSiteKey(site.site_key));
  assert.equal(mayPublish(site, owner_token), true);
  assert.equal(mayPublish(site, "nope"), false);
  assert.equal(mayPublish(site, undefined), false);
  assert.ok(!("token_hash" in publicSite(site)));
  assert.equal(mayPublish((await getSite(DEMO_SITE_KEY))!, undefined), true);
});

test("publish, install check and undo", async () => {
  const { site } = await createSite("harbor_test_kitchen", "Harbor Test Kitchen");
  const after = await publish(site, { id: "late_hours", title: "Late", text: "Open late." });
  assert.equal(after.published.length, 1);
  await markSeen(after, "https://harbortestkitchen.example");
  assert.equal((await getSite(site.site_key))!.installed_on, "https://harbortestkitchen.example");
  await markSeen(after, "javascript:alert(1)");
  assert.equal((await getSite(site.site_key))!.installed_on, "https://harbortestkitchen.example");
  assert.equal((await unpublish((await getSite(site.site_key))!, "late_hours")).published.length, 0);
});

test("the snippet carries the published fixes and reports where it runs", () => {
  const js = snippetScript([{ id: "a", title: "A", text: "Open late </script>" }], "https://surfaced.example/s/s_0123456789abcdef/seen");
  assert.match(js, /Open late \\u003c\/script>/);
  assert.match(js, /\/seen"\+"\?o="\+encodeURIComponent\(location\.origin\)/);
});

test("the preview is the real page with its scripts dropped and the same injector added", () => {
  const html = previewHtml('<html><head><title>x</title><script src="app.js"></script></head><body><main>Hi</main><script>go()</script></body></html>', "https://example.com/", [
    { id: "a", title: "A", text: "Open late." },
  ]);
  assert.match(html, /<head><base href="https:\/\/example.com\/">/);
  assert.doesNotMatch(html, /app\.js|go\(\)/);
  assert.match(html, /function surfacedApply[\s\S]*"Open late\."[\s\S]*<\/body>/);
});

test("the demo page runs the snippet", () => {
  assert.match(renderDemoSite("harbor_test_kitchen", "/s/demo-harbor-test-kitchen.js")!, /<script async src="\/s\/demo-harbor-test-kitchen\.js"><\/script>/);
});

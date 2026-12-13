import { test } from "node:test";
import assert from "node:assert/strict";
import { appendJsonLd, bodyOf, factsStated, insertCopy } from "./quad-candidates.js";

const frozen = "# quad\n\nloading page\n\n## this week on campus\n\n- event\n\n```json\n{\"@type\":\"WebSite\"}\n```\n";

test("insertCopy replaces only the 'loading page' line and keeps the rest byte for byte", () => {
  const out = insertCopy(frozen, "Quad is free.\n");
  assert.equal(out, frozen.replace("loading page", "Quad is free."));
  assert.throws(() => insertCopy("# quad\n\nno slot\n", "x"), /loading page/);
});

test("bodyOf drops the title, HTML comments and fenced blocks", () => {
  const md = "<!-- note -->\n# Title\n\nCopy here.\n\n```html\n<script></script>\n```\n";
  assert.equal(bodyOf(md), "Copy here.");
});

test("appendJsonLd adds one json block after the page, from a script tag", () => {
  const out = appendJsonLd(frozen, '<script type="application/ld+json">\n{"@type": "Organization", "email": "a@b.co"}\n</script>');
  assert.ok(out.startsWith(frozen.trimEnd()));
  assert.match(out, /```json\n\{"@type":"Organization","email":"a@b.co"\}\n```\n$/);
});

test("factsStated finds the facts AI gets wrong", () => {
  assert.deepEqual(factsStated("Quad is free. Sign up with your university email or Google. A mobile app is not available."), ["free", "signup", "no_app"]);
  assert.deepEqual(factsStated("find us on any browser + ios"), []);
});

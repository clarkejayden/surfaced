import { test } from "node:test";
import assert from "node:assert/strict";
import { pasteBlocks, pasteHtml, pastePlain } from "./paste.js";

const faq = `Pastis is a French bistro at 52 Gansevoort Street.

## Frequently asked questions

### What are Pastis's hours?
- Monday: 8am to 11pm
- Friday: 8am to **midnight**

### How late is Pastis open on Friday?
Until midnight.`;

test("fix text pastes without Markdown marks: headings as lines, lists as bullets", () => {
  const plain = pastePlain(faq);
  assert.ok(!/[#*]/.test(plain), plain);
  assert.equal(
    plain,
    "Pastis is a French bistro at 52 Gansevoort Street.\n\nFrequently asked questions\n\nWhat are Pastis's hours?\n\n• Monday: 8am to 11pm\n• Friday: 8am to midnight\n\nHow late is Pastis open on Friday?\n\nUntil midnight.",
  );
});

test("rich editors get real headings and lists, escaped", () => {
  assert.deepEqual(pasteBlocks(faq).map((b) => b.kind), ["p", "h", "h", "ul", "h", "p"]);
  assert.match(pasteHtml(faq), /<h3>What are Pastis's hours\?<\/h3>\n<ul><li>Monday: 8am to 11pm<\/li>/);
  assert.equal(pasteHtml("A & B <script>"), "<p>A &amp; B &lt;script&gt;</p>");
});

test("JSON-LD and other non-Markdown text comes through as it is", () => {
  const ld = '<script type="application/ld+json">{"@type":"Restaurant"}</script>';
  assert.equal(pastePlain(ld), ld);
});

# Quad FAQ to publish

`faq.md` is the answer-first FAQ to put on joinquad.ai, and `faq-jsonld.html` is its structured data for the page's `<head>`. Both come from the current fact sheet (`eval/businesses/quad/business.json`), via `npx tsx src/eval/quad-candidates.ts publish`.

**Put it in the page's HTML.** Today the homepage's copy only appears after the page loads in a browser, so crawlers see only the event lists. Copy added the same way would be invisible to AI too.

**What changed from the tested version.** The lift test (+30 points held out, ChatGPT lane, PR 59) ran on `../candidates/answer_first_faq.md`. Two wording fixes came after a check against the live site on 2026-12-12, and the facts are the same:
- "Columbia and about ten other campuses" is now "more than ten campuses, including Columbia". The site says "on 10+ campuses and more" and lists 12, including Columbia.
- "No, Quad is a website only" is now "Not yet. Quad works in any web browser." The site's iOS page says "coming soon to app store".

The tested candidates are unchanged and stay the record of what was measured. Rebuilding them now would give the new wording and new GPT text, so don't, unless you're re-running the lift test.

**Confirm with the founder before publishing:**
- "Free" and "shows club application deadlines": both came from the team via the founder, and no public page states them.
- Contact email: the footer uses support@, the Terms use admin@.
- Remove the footer's "find us on any browser + ios" line and the "download" button until the app ships, or the page contradicts the FAQ.

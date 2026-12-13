/**
 * One-click Apply: the checks every published fix passes, and the demo
 * restaurant's homepage.
 *
 * Fixes reach a real website through the Surfaced snippet (src/sites): the
 * owner pastes one line into Wix, Squarespace or WordPress once, and Apply
 * publishes from then on. The demo restaurant's page below runs that same
 * snippet, so the demo is the real thing on a site we own.
 *
 * Before anything is published:
 *  - the owner confirms every fact in the text is true;
 *  - text naming a claim nobody has verified (src/plan/inputs.ts) is refused.
 */
import { PLAN_INPUTS } from "../plan/plan.js";

export interface DemoSite {
  name: string;
  tagline: string;
  address: string;
  phone: string;
  hours: Array<[string, string]>;
  about: string;
  menu: Array<[string, string]>;
}

/** Sites this server hosts and may publish to. Keyed by business id. */
export const DEMO_SITES: Record<string, DemoSite> = {
  harbor_test_kitchen: {
    name: "Harbor Test Kitchen",
    tagline: "Seafood and a raw bar in the Meatpacking District",
    address: "100 Example Street, New York, NY",
    phone: "(212) 555-0142",
    hours: [
      ["Monday", "Closed"],
      ["Tuesday – Thursday", "5pm – 11pm"],
      ["Friday – Saturday", "5pm – midnight"],
      ["Sunday", "5pm – 10pm"],
    ],
    about: "A neighbourhood seafood restaurant with a warm dining room, a raw bar and a long table for groups.",
    menu: [
      ["Oysters, half dozen", "$21"],
      ["Grilled branzino", "$34"],
      ["Lobster roll", "$32"],
    ],
  },
};

export class ApplyError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Claims still unverified for this business that the text mentions. */
export function unverifiedIn(businessId: string, text: string): string[] {
  const claims = PLAN_INPUTS[businessId]?.unverified ?? [];
  const t = text.toLowerCase();
  const words: Record<string, RegExp> = {
    "Wheelchair access": /wheelchair|accessible/,
    "Typical main course price": /\$\s?\d|price/,
  };
  return claims.filter((c) => (words[c] ?? new RegExp(c.toLowerCase())).test(t));
}

/** Validate a fix before publishing; throws ApplyError with the reason. */
export function checkFix(businessId: string, req: { fix_id?: string; title?: string; text?: string; confirmed?: boolean }): { id: string; title: string; text: string } {
  const text = req.text?.trim();
  if (!req.fix_id || !req.title || !text) throw new ApplyError("Missing the fix to apply.", 400);
  if (text.length > 4000) throw new ApplyError("That text is too long to publish.", 400);
  if (req.confirmed !== true) throw new ApplyError("Confirm the facts in this text are true before publishing.", 409);
  const open = unverifiedIn(businessId, text);
  if (open.length) throw new ApplyError(`Confirm these facts first: ${open.join(", ")}.`, 409);
  return { id: req.fix_id, title: req.title, text };
}

// ---------------------------------------------------------------------------
// The demo homepage.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The demo restaurant's homepage. Fixes arrive through the real snippet, like any owner's site. */
export function renderDemoSite(businessId: string, snippetSrc: string): string | undefined {
  const site = DEMO_SITES[businessId];
  if (!site) return undefined;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(site.name)}: ${esc(site.tagline)}</title>
<meta name="description" content="${esc(site.about)}">
<meta name="robots" content="noindex">
<script async src="${esc(snippetSrc)}"></script>
<style>
body{margin:0;font:16px/1.6 Georgia,serif;color:#1d2a33;background:#f6f3ee}
header{background:#123;color:#f6f3ee;padding:48px 24px;text-align:center}
header h1{margin:0;font-size:40px;letter-spacing:.5px}header p{margin:6px 0 0;opacity:.8}
main{max-width:720px;margin:0 auto;padding:32px 24px}
section{margin:0 0 28px}h2{font-size:20px;border-bottom:1px solid #d9d2c5;padding-bottom:6px}
table{border-collapse:collapse;width:100%}td{padding:4px 0}td+td{text-align:right}
footer{font:12px system-ui,sans-serif;text-align:center;color:#7a7468;padding:16px}
</style>
</head>
<body>
<header><h1>${esc(site.name)}</h1><p>${esc(site.tagline)}</p></header>
<main>
<section><h2>About</h2><p>${esc(site.about)}</p></section>
<section><h2>Hours</h2><table>${site.hours.map(([d, h]) => `<tr><td>${esc(d)}</td><td>${esc(h)}</td></tr>`).join("")}</table></section>
<section><h2>Menu</h2><table>${site.menu.map(([d, p]) => `<tr><td>${esc(d)}</td><td>${esc(p)}</td></tr>`).join("")}</table></section>
<section><h2>Visit</h2><p>${esc(site.address)}<br>${esc(site.phone)}</p></section>
</main>
<footer>A demo restaurant site hosted by Surfaced for showing Apply. Not a real business.</footer>
</body>
</html>`;
}

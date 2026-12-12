/**
 * One-click Apply, for a website we control.
 *
 * Apply publishes a fix's text to a business's website. In this build that only
 * happens for a demo site we host ourselves (/demo/<business>): a made-up
 * restaurant whose homepage this server renders, so the owner can watch a fix
 * go live and undo it. A real owner's site or Google profile is never touched
 * here: for them Apply gives the exact text and where to paste it, and
 * publishing on their account would need that owner's explicit consent.
 *
 * Two checks before anything is published:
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

export const canPublish = (businessId: string) => businessId in DEMO_SITES;

export interface Applied {
  fix_id: string;
  title: string;
  text: string;
  applied_at: string;
}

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

/** Validate an Apply request; throws ApplyError with the reason when it can't be published. */
export function checkApply(businessId: string, req: { fix_id?: string; title?: string; text?: string; confirmed?: boolean }): Omit<Applied, "applied_at"> {
  if (!canPublish(businessId)) throw new ApplyError("We only publish to sites we host. Copy the text and paste it on your site instead.", 403);
  const text = req.text?.trim();
  if (!req.fix_id || !req.title || !text) throw new ApplyError("Missing the fix to apply.", 400);
  if (text.length > 4000) throw new ApplyError("That text is too long to publish.", 400);
  if (req.confirmed !== true) throw new ApplyError("Confirm the facts in this text are true before publishing.", 409);
  const open = unverifiedIn(businessId, text);
  if (open.length) throw new ApplyError(`Confirm these facts first: ${open.join(", ")}.`, 409);
  return { fix_id: req.fix_id, title: req.title, text };
}

// ---------------------------------------------------------------------------
// Store: Netlify Blobs on Netlify, memory elsewhere (local dev).

const memory = new Map<string, Applied[]>();

async function blobs() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: "applied", consistency: "strong" });
    await store.list({ prefix: "__probe__" });
    return store;
  } catch {
    return null;
  }
}

export async function listApplied(businessId: string): Promise<Applied[]> {
  const s = await blobs();
  if (!s) return memory.get(businessId) ?? [];
  return ((await s.get(businessId, { type: "json" })) as Applied[] | null) ?? [];
}

async function save(businessId: string, list: Applied[]) {
  const s = await blobs();
  if (s) await s.setJSON(businessId, list);
  else memory.set(businessId, list);
}

/** Publish (or replace) one fix on the business's site. */
export async function applyFix(businessId: string, fix: Omit<Applied, "applied_at">): Promise<Applied> {
  const applied = { ...fix, applied_at: new Date().toISOString() };
  const list = (await listApplied(businessId)).filter((a) => a.fix_id !== fix.fix_id);
  await save(businessId, [...list, applied]);
  return applied;
}

/** Undo: remove one fix, or every fix when no id is given. */
export async function undoApply(businessId: string, fixId?: string): Promise<Applied[]> {
  const list = fixId ? (await listApplied(businessId)).filter((a) => a.fix_id !== fixId) : [];
  await save(businessId, list);
  return list;
}

// ---------------------------------------------------------------------------
// The demo homepage.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text to show on the page, and any structured data to put in <head>. */
function splitJsonLd(text: string): { body: string; jsonld: string[] } {
  const jsonld: string[] = [];
  const body = text.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (_, json: string) => {
    jsonld.push(json.trim());
    return "";
  });
  return { body: body.trim(), jsonld };
}

export function renderDemoSite(businessId: string, applied: Applied[]): string | undefined {
  const site = DEMO_SITES[businessId];
  if (!site) return undefined;
  const parts = applied.map((a) => ({ a, ...splitJsonLd(a.text) }));
  const paragraphs = (t: string) =>
    t
      .split(/\n{2,}/)
      .map((p) => (/^#{1,3} /.test(p) ? `<h3>${esc(p.replace(/^#{1,3} /, ""))}</h3>` : `<p>${esc(p).replace(/\n/g, "<br>")}</p>`))
      .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(site.name)}: ${esc(site.tagline)}</title>
<meta name="description" content="${esc(site.about)}">
<meta name="robots" content="noindex">
${parts.flatMap((p) => p.jsonld.map((j) => `<script type="application/ld+json">${j}</script>`)).join("\n")}
<style>
body{margin:0;font:16px/1.6 Georgia,serif;color:#1d2a33;background:#f6f3ee}
header{background:#123;color:#f6f3ee;padding:48px 24px;text-align:center}
header h1{margin:0;font-size:40px;letter-spacing:.5px}header p{margin:6px 0 0;opacity:.8}
main{max-width:720px;margin:0 auto;padding:32px 24px}
section{margin:0 0 28px}h2{font-size:20px;border-bottom:1px solid #d9d2c5;padding-bottom:6px}
table{border-collapse:collapse;width:100%}td{padding:4px 0}td+td{text-align:right}
.update{background:#fff;border:1px solid #e1dbcf;border-left:4px solid #5b45e0;border-radius:6px;padding:14px 18px;margin:0 0 14px}
.update small{display:block;color:#7a7468;font:12px/1.4 system-ui,sans-serif;margin-top:8px}
.demo{font:12px system-ui,sans-serif;text-align:center;color:#7a7468;padding:16px}
</style>
</head>
<body>
<header><h1>${esc(site.name)}</h1><p>${esc(site.tagline)}</p></header>
<main>
${parts.length ? `<section id="updates"><h2>From the restaurant</h2>${parts.map((p) => `<div class="update" data-fix="${esc(p.a.fix_id)}">${paragraphs(p.body)}<small>Added ${esc(new Date(p.a.applied_at).toUTCString())} with Surfaced</small></div>`).join("")}</section>` : ""}
<section><h2>About</h2><p>${esc(site.about)}</p></section>
<section><h2>Hours</h2><table>${site.hours.map(([d, h]) => `<tr><td>${esc(d)}</td><td>${esc(h)}</td></tr>`).join("")}</table></section>
<section><h2>Menu</h2><table>${site.menu.map(([d, p]) => `<tr><td>${esc(d)}</td><td>${esc(p)}</td></tr>`).join("")}</table></section>
<section><h2>Visit</h2><p>${esc(site.address)}<br>${esc(site.phone)}</p></section>
</main>
<p class="demo">A demo restaurant site hosted by Surfaced for showing Apply. Not a real business.</p>
</body>
</html>`;
}

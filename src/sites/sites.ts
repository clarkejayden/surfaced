/**
 * Sites with the Surfaced snippet installed, and the fixes published to them.
 *
 * Installing gives two values:
 *  - site_key, public: it's in the snippet on the owner's page and only reads
 *    the published fixes;
 *  - owner_token, secret: kept in the owner's browser; publishing and undo
 *    need it, so nobody else can change their site. We store only its hash.
 * The demo restaurant's site is open (no token): it's ours.
 *
 * Netlify Blobs ("sites") on Netlify, memory locally.
 */
import { createHash, randomBytes } from "node:crypto";
import type { SnippetFix } from "./inject.js";

export interface Published extends SnippetFix {
  published_at: string;
}

export interface Site {
  site_key: string;
  business_id: string;
  business_name: string;
  /** sha256 of the owner token; null for our own demo site. */
  token_hash: string | null;
  created_at: string;
  /** Where the snippet last loaded (origin), and when. */
  installed_on?: string;
  last_seen?: string;
  published: Published[];
}

/** Our demo restaurant's site: open, and installed on our own /demo page. */
export const DEMO_SITE_KEY = "demo-harbor-test-kitchen";
const demoSite = (): Site => ({
  site_key: DEMO_SITE_KEY,
  business_id: "harbor_test_kitchen",
  business_name: "Harbor Test Kitchen",
  token_hash: null,
  created_at: new Date(0).toISOString(),
  published: [],
});

export const isSiteKey = (k: string) => /^(s_[a-f0-9]{16}|demo-[a-z0-9-]+)$/.test(k);
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

const memory = new Map<string, Site>();

async function blobs() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: "sites", consistency: "strong" });
    await store.list({ prefix: "__probe__" });
    return store;
  } catch {
    return null;
  }
}

export async function getSite(key: string): Promise<Site | undefined> {
  if (!isSiteKey(key)) return undefined;
  const s = await blobs();
  const site = s ? ((await s.get(key, { type: "json" })) as Site | null) ?? undefined : memory.get(key);
  return site ?? (key === DEMO_SITE_KEY ? demoSite() : undefined);
}

async function put(site: Site) {
  const s = await blobs();
  if (s) await s.setJSON(site.site_key, site);
  else memory.set(site.site_key, site);
}

/** Install: a new site key and the owner's secret token (returned once). */
export async function createSite(businessId: string, businessName: string): Promise<{ site: Site; owner_token: string }> {
  const owner_token = randomBytes(24).toString("hex");
  const site: Site = {
    site_key: `s_${randomBytes(8).toString("hex")}`,
    business_id: businessId,
    business_name: businessName,
    token_hash: hash(owner_token),
    created_at: new Date().toISOString(),
    published: [],
  };
  await put(site);
  return { site, owner_token };
}

/** May this caller publish to the site? Our demo site is open; others need the owner's token. */
export const mayPublish = (site: Site, token: string | undefined) => site.token_hash === null || (!!token && hash(token) === site.token_hash);

export async function publish(site: Site, fix: SnippetFix): Promise<Site> {
  const next = { ...site, published: [...site.published.filter((p) => p.id !== fix.id), { ...fix, published_at: new Date().toISOString() }] };
  await put(next);
  return next;
}

export async function unpublish(site: Site, fixId?: string): Promise<Site> {
  const next = { ...site, published: fixId ? site.published.filter((p) => p.id !== fixId) : [] };
  await put(next);
  return next;
}

/** The snippet loaded on a page: remember where (http(s) origins only). */
export async function markSeen(site: Site, origin: string | null): Promise<void> {
  if (!origin || !/^https?:\/\/[^/\s]+$/.test(origin)) return;
  await put({ ...site, installed_on: origin, last_seen: new Date().toISOString() });
}

/** What the dashboard may know about a site (never the token hash). */
export const publicSite = ({ token_hash: _t, ...rest }: Site) => rest;

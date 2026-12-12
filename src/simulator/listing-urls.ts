/**
 * Pure URL helpers for listing pages, split from browser.ts so modules that only
 * classify URLs (organic.ts, and through it the simulator on Netlify Server) don't
 * pull String's Playwright browser into their bundle.
 */
import type { SnapshotKind } from "../shared/types.js";

export const hostOk = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
export const googleHosts = ["google.com", "www.google.com", "maps.google.com"];

export function isGoogleDirectionsUrl(url: URL): boolean {
  return googleHosts.includes(url.hostname) && /^\/maps\/dir(?:\/|$)/.test(url.pathname);
}

/** Only listing pages we can read from the public web. Returns the allowed asset hosts, or undefined if unsupported. */
export function browserScope(input: string, kind: SnapshotKind): { origin: string; hosts: string[] } | undefined {
  let url: URL;
  try { url = new URL(input); } catch { return undefined; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
  const host = url.hostname.toLowerCase();
  if (kind === "yelp" && hostOk(host, "yelp.com") && url.pathname.startsWith("/biz/")) {
    return { origin: url.origin, hosts: ["yelp.com", "yelpcdn.com"] };
  }
  if (kind === "google_business_profile") {
    const maps = googleHosts.includes(host) && (/^\/(maps|search)(\/|$)/.test(url.pathname) ||
      (host === "maps.google.com" && url.pathname === "/"));
    if (maps) return { origin: url.origin, hosts: ["google.com", "gstatic.com", "googleusercontent.com"] };
  }
  return undefined;
}

/** Recognize publisher listing URLs in audit/organic results for browser rendering. */
export function listingKind(input: string): SnapshotKind | undefined {
  if (browserScope(input, "yelp")) return "yelp";
  if (browserScope(input, "google_business_profile")) {
    const url = new URL(input);
    if (url.pathname.startsWith("/maps/place/") || url.searchParams.has("cid")) return "google_business_profile";
  }
}

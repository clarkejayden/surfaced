/**
 * String hosted Browser capture for public Yelp and Google Business Profile listings.
 * Connection pattern follows the source inspector: CDP over String's wss endpoint with a
 * bearer header, remote-side request interception, always-closed session. It reads
 * visible text only. It never signs in, solves challenges, or retries blocked pages.
 */
import type { SnapshotKind } from "../shared/types.js";

const ENDPOINT = "wss://browser.usestring.ai/v1/connect?timeout=2m";
const MAX_CHARS = 2 * 1024 * 1024;

export class BrowserCaptureError extends Error {
  constructor(readonly code: "unsupported" | "blocked" | "failed", message: string) {
    super(message);
  }
}

export interface BrowserOptions {
  geolocation?: { latitude: number; longitude: number };
}

export interface BrowserResult {
  status: number;
  markdown: string;
  finalUrl: string;
}

export type BrowserCapture = (url: string, kind: SnapshotKind, options?: BrowserOptions) => Promise<BrowserResult>;

/** Minimal Playwright surface we rely on, so tests can supply a fake. */
export interface BrowserClient {
  connectOverCDP(endpoint: string, options: { headers: Record<string, string>; timeout: number }): Promise<any>;
}

const hostOk = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const googleHosts = ["google.com", "www.google.com", "maps.google.com"];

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

const BLOCKED_PATH = /\/(login|signin|sign-in|signup|captcha|challenge|consent|sorry)\b/i;
const BLOCKED_TEXT = /(verify you are (a )?human|unusual traffic|are you a robot|enable javascript and cookies|access denied|captcha|before you continue to google|sign in to continue|log in to continue)/i;

/** String's signed-in interact tool waits for the listing heading after client-side hydration. */
export function signedInListingBrowser(
  interact: (url: string) => Promise<{ body?: unknown; finalUrl?: unknown; statusCode?: unknown; error?: unknown; failedActionIndex?: unknown }>,
): BrowserCapture {
  return async (url, kind, { geolocation } = {}) => {
    if (!browserScope(url, kind)) throw new BrowserCaptureError("unsupported", "Use a full public listing URL");
    if (geolocation) {
      if (process.env.STRING_API_KEY) return stringBrowser()(url, kind, { geolocation });
      throw new BrowserCaptureError("unsupported", "Precise browser coordinates need STRING_API_KEY. For an identified listing use a textual search location with signed-in String.");
    }
    const result = await interact(url);
    if (result.error || typeof result.failedActionIndex === "number") {
      throw new BrowserCaptureError("failed", "String Browser did not load the listing heading");
    }
    const { statusCode, body, finalUrl } = result;
    if (typeof statusCode !== "number" || statusCode < 200 || statusCode >= 300 ||
        typeof finalUrl !== "string" || !browserScope(finalUrl, kind) || BLOCKED_PATH.test(new URL(finalUrl).pathname)) {
      throw new BrowserCaptureError("blocked", "String Browser could not read the public listing at its destination");
    }
    if (typeof body !== "string" || !body.trim() || body.length > MAX_CHARS ||
        (body.length < 4000 && BLOCKED_TEXT.test(body))) {
      throw new BrowserCaptureError("failed", "The listing returned no usable public text");
    }
    return { status: statusCode, markdown: body, finalUrl };
  };
}

// Runs inside the remote page: visible headings, paragraphs and list items as Markdown.
const EXTRACT = `(() => {
  const root = document.querySelector('main,[role=main]:has(h1)') ?? document.body;
  const lines = new Set();
  for (const node of root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,button[data-item-id],a[data-item-id]')) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const text = (node.innerText.trim() || (node.hasAttribute('data-item-id') && node.getAttribute('aria-label')) || '')
      .trim().replace(/\\s+/g, ' ');
    if (!text) continue;
    const tag = node.tagName;
    lines.add(tag[0] === 'H' ? '#'.repeat(Number(tag[1])) + ' ' + text : tag === 'LI' ? '- ' + text : text);
  }
  return [...lines].join('\\n\\n');
})()`;

export function stringBrowser(
  { key = process.env.STRING_API_KEY, client }: { key?: string; client?: BrowserClient } = {},
): BrowserCapture {
  return async (url, kind, options = {}) => {
    const scope = browserScope(url, kind);
    if (!scope) throw new BrowserCaptureError("unsupported", `Browser capture is not supported for ${kind} URL`);
    if (!key?.trim()) throw new BrowserCaptureError("unsupported", "STRING_API_KEY is required for browser capture");
    const chromium = client ?? ((await import("playwright-core")).chromium as unknown as BrowserClient);
    let browser: any;
    let context: any;
    try {
      try {
        browser = await chromium.connectOverCDP(ENDPOINT, { headers: { Authorization: `Bearer ${key}` }, timeout: 25_000 });
      } catch {
        throw new BrowserCaptureError("failed", "Could not connect to String Browser");
      }
      context = await browser.newContext({
        acceptDownloads: false, serviceWorkers: "block", viewport: { width: 1280, height: 900 },
        ...(options.geolocation ? { geolocation: options.geolocation } : {}),
      });
      if (options.geolocation) await context.grantPermissions(["geolocation"], { origin: scope.origin });
      await context.routeWebSocket("**/*", (socket: any) => socket.close());
      const page = await context.newPage();
      // Intercept in remote Chromium. Navigation redirects must stay on public listings.
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
      cdp.on("Fetch.requestPaused", async (event: any) => {
        const { requestId, request, resourceType, responseStatusCode, responseHeaders, responseErrorReason } = event;
        const fail = () => cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }).catch(() => {});
        try {
          const address = new URL(request.url);
          const allowed = address.protocol === "https:" && !address.port && !address.username && !address.password &&
            scope.hosts.some((domain) => hostOk(address.hostname, domain)) && ["GET", "HEAD"].includes(request.method);
          const redirect = responseStatusCode >= 300 && responseStatusCode < 400 && responseStatusCode !== 304;
          const location: string | undefined = redirect
            ? responseHeaders?.find(({ name }: { name: string }) => name.toLowerCase() === "location")?.value : undefined;
          const target = location && new URL(location, address);
          const listingRedirect = target && resourceType === "Document" && browserScope(target.href, kind) &&
            !BLOCKED_PATH.test(target.pathname);
          if (!allowed || (redirect && !listingRedirect) || responseErrorReason) await fail();
          else if (responseStatusCode !== undefined) await cdp.send("Fetch.continueResponse", { requestId });
          else await cdp.send("Fetch.continueRequest", { requestId, interceptResponse: true });
        } catch { await fail(); }
      });
      await page.addInitScript(() => { (globalThis as any).open = () => null; });
      context.on("page", (popup: any) => { if (popup !== page) void popup.close().catch(() => {}); });
      page.setDefaultTimeout(8000);
      const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
      const status: number = response?.status?.() ?? 0;
      if (status === 401 || status === 403 || status === 429 || status === 999) {
        throw new BrowserCaptureError("blocked", `Listing blocked automated access (HTTP ${status}); not retried`);
      }
      if (!response?.ok?.()) throw new BrowserCaptureError("failed", `Listing returned HTTP ${status}`);
      if (kind === "google_business_profile") {
        // Maps can render the listing after the initial document is ready.
        await page.waitForSelector("h1", { state: "visible", timeout: 8000 }).catch(() => {});
      }
      const finalUrl: string = page.url();
      const final = new URL(finalUrl);
      if (!browserScope(finalUrl, kind) || BLOCKED_PATH.test(final.pathname)) {
        throw new BrowserCaptureError("blocked", "Listing redirected to a login, consent, or challenge page; not captured");
      }
      const markdown: string = await page.evaluate(EXTRACT);
      if (!markdown.trim() || markdown.length > MAX_CHARS) {
        throw new BrowserCaptureError("failed", "Browser yielded no readable visible text");
      }
      if (BLOCKED_TEXT.test(markdown.slice(0, 4000)) && markdown.length < 4000) {
        throw new BrowserCaptureError("blocked", "Listing showed a challenge or sign-in wall; not captured");
      }
      return { status, markdown, finalUrl };
    } catch (error) {
      if (error instanceof BrowserCaptureError) throw error;
      throw new BrowserCaptureError("failed", "String Browser could not complete the capture");
    } finally {
      try { await context?.close(); } catch { /* session is closed below */ }
      try { await browser?.close(); } catch { /* nothing more to release */ }
    }
  };
}

/**
 * String Web Access client (workstream 1, Kian). Request and response fields
 * follow String's OpenAPI spec (https://usestring.ai/openapi.json, read
 * 2026-12-12): `/search` with `engine: "google_ai_mode"` returns `aiMode`
 * (text, markdown, cited `sources` with the quoted `snippet`, and the `places`
 * the answer names); `engine: "google"` returns `results` plus the local pack
 * (`places`); `searchType: "places"` returns 20 businesses a page.
 *
 * Location (`coordinates`, `location`) needs an API key; keyless calls only
 * take the basic fields. Not yet run against a live key.
 */
import { fetchOk, HttpError, withRetry } from "../util/async.js";

const BASE = process.env.STRING_BASE_URL ?? "https://request.usestring.ai/v1";

export interface Coordinates {
  latitude: number;
  longitude: number;
  radius?: number; // meters
}

export interface Where {
  location?: string;
  coordinates?: Coordinates;
}

/**
 * Set STRING_KEY_VIA_PROXY=1 when the key is stored as a network secret: the
 * cloud environment's proxy adds the Authorization header after the request
 * leaves the container, so the key never appears in process.env. Only set it
 * when that secret is configured for *.usestring.ai, or calls go out keyless.
 */
export const stringKeyViaProxy = () => process.env.STRING_KEY_VIA_PROXY === "1";

export const hasStringKey = () => !!process.env.STRING_API_KEY?.trim() || stringKeyViaProxy();

/** Authorization header from STRING_API_KEY; empty when the proxy adds it (or keyless). */
export function stringAuth(): Record<string, string> {
  const key = process.env.STRING_API_KEY?.trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

function headers(): Record<string, string> {
  return { "Content-Type": "application/json", ...stringAuth() }; // keyless works for basic fetch/search only
}

/** Location fields need a key; keyless calls take only the basic fields. */
function located(where: Where): Record<string, unknown> {
  return hasStringKey() ? { country: "us", ...where } : {};
}

/** AI Mode marks its highlighted phrases inline; drop the markers, keep the words. */
export const stripHighlights = (s: string) => s.replace(/\s*\[Highlight (?:start|end)\]\s*/g, (m) => (/^\s|\s$/.test(m) ? " " : "")).replace(/ {2,}/g, " ");

async function post(path: string, body: unknown, timeoutMs = 90_000, signal?: AbortSignal): Promise<Response> {
  const request = () => fetchOk(`${BASE}${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), timeoutMs, signal });
  return signal ? request() : withRetry(request);
}

// ---------------------------------------------------------------------------
// Fetch

export interface FetchedPage {
  url: string;
  /** The destination site's status; >= 400 is a failed read. */
  status: number;
  markdown: string;
}

/** Fetch a page as Markdown. `readable` drops navigation and footers. */
export async function fetchMarkdown(
  url: string,
  opts: { executeJS?: boolean; readable?: boolean; signal?: AbortSignal } = {},
): Promise<FetchedPage> {
  const body: Record<string, unknown> = { url, format: "markdown" };
  if (opts.executeJS) body.executeJS = true;
  if (opts.readable && hasStringKey()) body.markdownMode = "readable";
  const res = await post("/fetch", body, undefined, opts.signal);
  const status = Number(res.headers.get("x-status-code") ?? res.status);
  return { url, status, markdown: await res.text() };
}

/**
 * A page's HTML after its scripts ran, as a visitor's browser would have it:
 * the base for an exact preview of a change. Keyless calls may use executeJS.
 */
export async function fetchRenderedHtml(url: string): Promise<{ status: number; html: string }> {
  const res = await post("/fetch", { url, format: "json", executeJS: true });
  const env = (await res.json()) as { statusCode?: number; data?: unknown };
  return { status: Number(env.statusCode ?? res.headers.get("x-status-code") ?? res.status), html: typeof env.data === "string" ? env.data : "" };
}

/**
 * A screenshot of the page as a visitor sees it, for the live feed's evidence.
 * Runs in String's browser (needs a key; keyless refuses screenshots) and is
 * billed as one browser fetch. The response is the JSON envelope with
 * `screenshot: { format, base64 }` (docs.usestring.ai/screenshots/browser-actions).
 * Returns a data URI, or undefined when String gave no image.
 */
export async function screenshotPage(url: string, opts: { quality?: number; timeoutMs?: number } = {}): Promise<string | undefined> {
  if (!hasStringKey()) return undefined;
  const res = await fetchOk(`${BASE}/fetch`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      url,
      format: "markdown",
      waitUntil: "load",
      actions: [{ type: "screenshot", quality: opts.quality ?? 55 }],
    }),
    timeoutMs: opts.timeoutMs ?? 60_000,
  });
  const raw = (await res.json()) as { screenshot?: { format?: string; base64?: string } };
  const shot = raw.screenshot;
  if (!shot?.base64) return undefined;
  const type = shot.format === "jpeg" || shot.format === "jpg" ? "jpeg" : (shot.format ?? "png");
  return `data:image/${type};base64,${shot.base64}`;
}

// ---------------------------------------------------------------------------
// String redirect links

const resolved = new Map<string, string>();

/**
 * Some result and citation URLs come back as String redirect links
 * (`request.usestring.ai/v1/search/link/...`), which answer 302 to the real
 * page. Resolve them so domain matching and citation rates see real hosts.
 * Unresolvable links are returned unchanged.
 */
export async function resolveLink(url: string | undefined, signal?: AbortSignal): Promise<string | undefined> {
  if (!url || !/^https:\/\/request\.usestring\.ai\/v1\/search\/link\//.test(url)) return url;
  const hit = resolved.get(url);
  if (hit) return hit;
  try {
    const timeout = AbortSignal.timeout(15_000);
    const res = await fetch(url, { redirect: "manual", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    const loc = res.headers.get("location");
    if (loc) {
      resolved.set(url, loc);
      return loc;
    }
  } catch {
    // fall through
  }
  return url;
}

async function resolveAll<T extends { url?: string }>(items: T[], signal?: AbortSignal): Promise<T[]> {
  return Promise.all(items.map(async (it) => ({ ...it, url: await resolveLink(it.url, signal) })));
}

// ---------------------------------------------------------------------------
// Google AI Mode

export interface AiModeSource {
  title?: string;
  url?: string;
  /** The passage of the page the citation quotes: our paragraph trace for AI Mode. */
  snippet?: string;
  source?: string;
  urlUnresolved?: true;
}

export interface AiModePlace {
  name: string;
  category?: string;
  rating?: number;
  reviews?: number;
  priceLevel?: string;
  status?: string;
  address?: string;
  url?: string;
}

export interface AiModeAnswer {
  text: string;
  markdown: string;
  sources: AiModeSource[];
  places: AiModePlace[];
}

interface SearchAiModeResponse {
  aiMode?: { text?: string; markdown?: string; sources?: AiModeSource[]; places?: AiModePlace[] };
}

/** Ask Google AI Mode, placed at the venue. Needs an API key (location is not a keyless field). */
export async function askAiMode(query: string, where: Where): Promise<AiModeAnswer> {
  const res = await post("/search", { query, engine: "google_ai_mode", language: "en", ...located(where) });
  const raw = (await res.json()) as SearchAiModeResponse;
  if (!raw.aiMode) throw new HttpError("String AI Mode returned no aiMode block", 502);
  return {
    text: stripHighlights(raw.aiMode.text ?? ""),
    markdown: stripHighlights(raw.aiMode.markdown ?? raw.aiMode.text ?? ""),
    sources: await resolveAll(raw.aiMode.sources ?? []),
    places: await resolveAll(raw.aiMode.places ?? []),
  };
}

// ---------------------------------------------------------------------------
// Google web and places

export interface SearchResult {
  position: number;
  title: string;
  url?: string;
  snippet: string;
  source?: string;
}

export interface SearchPlace {
  position: number;
  name: string;
  category?: string;
  rating?: number;
  reviews?: number;
  address?: string;
  phone?: string;
  hours?: string;
  /** The business's own website, when Google shows one. */
  url?: string;
  mapsUrl?: string;
}

export interface GoogleResults {
  results: SearchResult[];
  places: SearchPlace[];
}

/** Ordinary Google results plus the local pack (`places`), placed at the venue. */
export async function searchGoogle(query: string, where: Where, opts: { searchCount?: number; signal?: AbortSignal } = {}): Promise<GoogleResults> {
  const { signal, searchCount } = opts;
  const res = await post("/search", { query, language: "en", ...located(where), ...(hasStringKey() && searchCount !== undefined ? { searchCount } : {}) }, undefined, signal);
  const raw = (await res.json()) as Partial<GoogleResults> & { zeroResults?: boolean };
  if (!Array.isArray(raw?.results) && raw?.zeroResults !== true && !(Array.isArray(raw?.places) && raw.places.length)) {
    throw new Error("String search returned no ranked results, places or zero-result receipt");
  }
  const [results, places] = await Promise.all([resolveAll(raw.results ?? [], signal), resolveAll(raw.places ?? [], signal)]);
  signal?.throwIfAborted();
  return { results, places };
}

/** Google's Places tab: 20 businesses a page, placed at the venue. */
export async function searchPlaces(query: string, where: Where): Promise<SearchPlace[]> {
  const res = await post("/search", { query, language: "en", ...(hasStringKey() ? { searchType: "places", ...located(where) } : {}) });
  const raw = (await res.json()) as { places?: SearchPlace[] };
  return resolveAll(raw.places ?? []);
}

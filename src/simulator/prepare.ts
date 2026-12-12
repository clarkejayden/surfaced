import { createHash } from "node:crypto";
import { fetchMarkdown, searchGoogle, type Coordinates } from "../engines/string.js";
import { BrowserCaptureError, isGoogleDirectionsUrl, listingKind, stringBrowser, type BrowserCapture } from "./browser.js";
import { snapshotCache, SnapshotCacheMiss, type SnapshotCacheOptions } from "./snapshot-cache.js";
import type { AnswerRecord, EngineId, Prompt, Snapshot, SnapshotKind, SnapshotSet } from "../shared/types.js";

interface PageSpec {
  url: string;
  kind: SnapshotKind;
  business_id?: string;
  executeJS?: boolean;
  /** Browser location for yelp/google_business_profile pages; defaults to where.coordinates. */
  geolocation?: { latitude: number; longitude: number };
}

/** Remote String clients; tests and the CLI default can swap them. */
export interface StringClients {
  fetchMarkdown: typeof fetchMarkdown;
  /** The collector validates the results array from either the HTTP or MCP transport. */
  searchGoogle: (query: string, where: PrepareOptions["where"]) => Promise<unknown>;
  /** Hosted Browser capture for public Yelp / Google Business Profile listings. */
  browser?: BrowserCapture;
  /** Prevent differently rendered listing text from sharing a snapshot-cache entry. */
  browserCacheKey?: string;
  /** Resolve String search links from their first redirect response. */
  resolveSearchLink?: (url: string) => Promise<string | undefined>;
}

class PageFailure extends Error {}

type SourceRole = "owner" | "cited" | "organic";
interface PromptCoverage {
  auditRows: number;
  scoredRows: number;
  citedCandidates: number;
  sources: Array<{ url: string; role: SourceRole; snapshotId: string }>;
}

export interface PrepareOptions {
  id: string;
  prompts: Prompt[];
  baseline: AnswerRecord[];
  /** Required for a mixed-engine audit. Without this, infer a single engine if present. */
  engine?: EngineId;
  /** Freeze only prompt IDs present in the selected audit. */
  scopeToAudit?: boolean;
  /** Explicit owner pages plus classifications for cited or organic sources. */
  pages: PageSpec[];
  where: { location?: string; coordinates?: Coordinates };
  maxPages?: number;
  /** Request cache. Change `batch` (or SNAPSHOT_CAPTURE_BATCH) to refresh; CACHE_ONLY=1 replays without remote calls. */
  cache?: Pick<SnapshotCacheOptions, "dir" | "batch">;
}

const ownerKinds = new Set<SnapshotKind>(["own_site", "google_business_profile", "yelp"]);

function publicUrl(input: string): string | undefined {
  try {
    const url = new URL(input);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

function isStringSearchLink(url: string): boolean {
  const address = new URL(url);
  return address.hostname === "request.usestring.ai" && /^\/v1\/search\/link(?:\/|$)/.test(address.pathname);
}

// Matches the signed search-link response used by the source inspector. The
// destination is read later via String, so this request never follows the link.
export async function resolveStringSearchLink(url: string, request = fetch): Promise<string | undefined> {
  const address = new URL(url);
  if (address.origin !== "https://request.usestring.ai" || !/^\/v1\/search\/link\/v1\.[\w.-]+$/.test(address.pathname)) return;
  const response = await request(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(9000) });
  const destination = response.headers.get("location");
  if ([301, 302, 303, 307, 308].includes(response.status) && destination) return destination;
}

/** Capture once with String, then save the resulting set for offline simulation. */
export async function prepareSnapshots(
  { id, prompts, baseline, engine, scopeToAudit = false, pages, where, maxPages = 8, cache: cacheOptions }: PrepareOptions,
  string: StringClients = { fetchMarkdown, searchGoogle, resolveSearchLink: resolveStringSearchLink },
) {
  if (!Array.isArray(prompts) || !Array.isArray(baseline)) throw new Error("Provide Prompt[] and real AnswerRecord[] arrays");
  const engines = new Set<EngineId>(["google_ai_mode", "chatgpt"]);
  if (engine !== undefined && !engines.has(engine)) throw new Error("Select engine google_ai_mode or chatgpt");
  if (baseline.some((row) => row?.source !== "real")) throw new Error("Snapshot preparation expects a saved real baseline");
  if (baseline.some((row) => !engines.has(row.engine))) throw new Error("Audit rows must identify a supported engine");
  const auditEngines = new Set(baseline.map((row) => row.engine));
  if (!engine && auditEngines.size > 1) throw new Error("Select an engine explicitly for a mixed-engine audit");
  const selectedEngine = engine ?? baseline[0]?.engine;
  const selected = baseline.filter((row) => row.engine === selectedEngine);
  if ((engine || scopeToAudit) && !selected.length) throw new Error(`No real audit rows for requested engine ${engine ?? "(unspecified)"}`);

  const promptIds = new Set<string>();
  for (const prompt of prompts) {
    if (typeof prompt?.id !== "string" || !prompt.id.trim() || typeof prompt.text !== "string" || !prompt.text.trim() ||
        promptIds.has(prompt.id)) throw new Error("Provide distinct prompt IDs and nonempty prompt text");
    promptIds.add(prompt.id);
  }
  const auditByPrompt = new Map<string, AnswerRecord[]>();
  for (const row of selected) {
    if (!promptIds.has(row.prompt)) throw new Error(`Audit prompt ID "${row.prompt}" is missing from the prompt list`);
    if (!["ok", "no_answer", "error"].includes(row.status) || !Array.isArray(row.cited_urls) ||
        row.cited_urls.some((url) => typeof url !== "string")) throw new Error(`Invalid audit row for prompt "${row.prompt}"`);
    const rows = auditByPrompt.get(row.prompt) ?? [];
    rows.push(row);
    auditByPrompt.set(row.prompt, rows);
  }

  const cache = snapshotCache(cacheOptions);
  const replay = process.env.CACHE_ONLY === "1";
  const browser = string.browser ?? stringBrowser();
  const stats = { batch: cache.batch, replay, reused: 0, remote: 0, misses: 0 };
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 8) throw new Error("maxPages must be between 1 and 8");
  if (!where.location?.trim() && !where.coordinates) throw new Error("Provide a location or coordinates for natural search");
  const byUrl = new Map<string, PageSpec>();
  for (const page of pages) {
    const url = publicUrl(page.url);
    if (!url || byUrl.has(url)) throw new Error("Pages must have distinct, valid HTTP(S) URLs");
    if (isStringSearchLink(url)) throw new Error("Use the destination URL for explicit pages");
    if (ownerKinds.has(page.kind) && !page.business_id) throw new Error(`Provide business_id for ${page.kind}: ${url}`);
    byUrl.set(url, page);
  }
  const ownerUrls = [...byUrl].filter(([, { kind }]) => ownerKinds.has(kind)).map(([url]) => url);
  if (ownerUrls.length > maxPages) throw new Error("Explicit owner pages exceed maxPages");

  const set: SnapshotSet = { id: engine ? `${id}-${engine}` : id, context: Object.create(null), snapshots: {} };
  const failures: Array<{ prompt: string; url?: string; reason: string }> = [];
  const captured = new Map<string, { snapshotId: string } | { reason: string }>();
  const resolved = new Map<string, { url: string } | { reason: string }>();
  const coverage = {
    engine: selectedEngine ?? null, auditRows: selected.length,
    prompts: Object.create(null) as Record<string, PromptCoverage>,
  };

  async function resolveCandidate(url: string) {
    const prior = resolved.get(url);
    if (prior) return prior;
    let result: { url: string } | { reason: string };
    try {
      const read = await cache.read({ type: "search-link", url }, async () => {
        const location = await string.resolveSearchLink?.(url);
        const destination = location && publicUrl(location);
        if (!destination || isStringSearchLink(destination)) throw new PageFailure("Unresolved String search link");
        return { url: destination };
      });
      if (read.cached) stats.reused++; else stats.remote++;
      result = read.value;
    } catch (error) {
      if (error instanceof SnapshotCacheMiss) {
        stats.misses++;
        result = { reason: `Cache miss (CACHE_ONLY, batch "${cache.batch}"): String search link was not resolved` };
      } else result = { reason: "Unresolved String search link; provide the verified destination URL" };
    }
    resolved.set(url, result);
    return result;
  }

  for (const prompt of prompts) {
    const audit = auditByPrompt.get(prompt.id) ?? [];
    if (scopeToAudit && !audit.length) continue;
    const scored = audit.filter((row) => row.status === "ok");
    const cited = [...new Set(scored.flatMap((row) => row.cited_urls))];
    const detail: PromptCoverage = { auditRows: audit.length, scoredRows: scored.length, citedCandidates: cited.length, sources: [] };
    coverage.prompts[prompt.id] = detail;
    const ids: string[] = [];
    const seen = new Set<string>();
    set.context[prompt.id] = ids;

    async function addCandidates(candidates: string[], role: SourceRole) {
      let attempts = 0;
      for (const candidate of candidates) {
        if (ids.length === maxPages || attempts === maxPages) break;
        let url = publicUrl(candidate);
        if (!url) {
          failures.push({ prompt: prompt.id, url: candidate, reason: "Invalid HTTP(S) source URL" });
          continue;
        }
        if (seen.has(url)) continue;
        attempts++;
        if (isStringSearchLink(url)) {
          seen.add(url);
          const resolution = await resolveCandidate(url);
          if ("reason" in resolution) {
            failures.push({ prompt: prompt.id, url, reason: resolution.reason });
            continue;
          }
          url = resolution.url;
          if (seen.has(url)) continue;
        }
        seen.add(url);
        const destination = new URL(url);
        if (isGoogleDirectionsUrl(destination)) {
          failures.push({ prompt: prompt.id, url, reason: "Google Maps directions link skipped; no listing page to freeze" });
          continue;
        }
        let result = captured.get(url);
        if (!result) {
          const page = byUrl.get(url);
          const kind = page?.kind ?? "other";
          const browserKind = kind === "yelp" || kind === "google_business_profile" ? kind : listingKind(url);
          const geo = page?.geolocation ?? (where.coordinates
            ? { latitude: where.coordinates.latitude, longitude: where.coordinates.longitude } : undefined);
          const render = browserKind ? string.browserCacheKey ?? "browser" : page?.executeJS ? "markdown+js" : "markdown";
          try {
            const read = await cache.read({ type: "page", url, render, ...(browserKind ? { kind: browserKind, geo } : {}) }, async () => {
              if (browserKind) {
                try {
                  const r = await browser(url, browserKind, geo ? { geolocation: geo } : {});
                  if (r.status < 200 || r.status >= 300) throw new PageFailure(`Listing returned HTTP ${r.status}`);
                  if (!r.markdown.trim()) throw new PageFailure("Empty browser text");
                  return { status: r.status, markdown: r.markdown };
                } catch (error) {
                  if (error instanceof BrowserCaptureError) throw new PageFailure(`Browser ${error.code}: ${error.message}`);
                  throw error;
                }
              }
              const response = await string.fetchMarkdown(url, page?.executeJS ? { executeJS: true } : {});
              if (response.status < 200 || response.status >= 300) throw new PageFailure(`Page returned HTTP ${response.status}`);
              if (!response.markdown.trim()) throw new PageFailure("Empty Markdown");
              return { status: response.status, markdown: response.markdown };
            });
            if (read.cached) stats.reused++; else stats.remote++;
            const snapshotId = createHash("sha256").update(url).digest("hex").slice(0, 24);
            const snapshot: Snapshot = {
              id: snapshotId, url, kind, fetched_at: read.saved_at, markdown: read.value.markdown,
            };
            if (page?.business_id) snapshot.business_id = page.business_id;
            set.snapshots[snapshotId] = snapshot;
            result = { snapshotId };
          } catch (error) {
            if (error instanceof SnapshotCacheMiss) {
              stats.misses++;
              result = { reason: `Cache miss (CACHE_ONLY, batch "${cache.batch}"): page was not captured` };
            } else if (error instanceof PageFailure) {
              result = { reason: error.message };
            } else {
              result = { reason: browserKind ? "String browser capture failed" : "String fetch failed" };
            }
          }
          captured.set(url, result);
        }
        if ("snapshotId" in result) {
          ids.push(result.snapshotId);
          detail.sources.push({ url, role, snapshotId: result.snapshotId });
        }
        else failures.push({ prompt: prompt.id, url, reason: result.reason });
      }
    }

    await addCandidates(ownerUrls, "owner");
    await addCandidates(cited, "cited");
    if (ids.length === maxPages) continue;

    try {
      const read = await cache.read(
        { type: "search", engine: "google", query: prompt.text, location: where.location?.trim().toLowerCase(), coordinates: where.coordinates },
        async () => {
          const natural = await string.searchGoogle(prompt.text, where) as { results?: Array<{ url?: unknown }> };
          if (!Array.isArray(natural?.results)) throw new PageFailure("String natural search returned no results array");
          return { urls: natural.results.flatMap((row) => typeof row?.url === "string" ? [row.url] : []) };
        },
      );
      if (read.cached) stats.reused++; else stats.remote++;
      await addCandidates(read.value.urls, "organic");
    } catch (error) {
      if (error instanceof SnapshotCacheMiss) {
        stats.misses++;
        failures.push({ prompt: prompt.id, reason: `Cache miss (CACHE_ONLY, batch "${cache.batch}"): natural search was not captured` });
      } else failures.push({ prompt: prompt.id, reason: error instanceof PageFailure ? error.message : "String natural search failed" });
    }
  }
  return { set, failures, capture: stats, coverage };
}

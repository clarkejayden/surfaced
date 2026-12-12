import { createHash } from "node:crypto";
import type { Snapshot, SnapshotKind, SnapshotSet } from "../shared/types.js";
import { isGoogleDirectionsUrl, listingKind } from "./listing-urls.js";

const ownerKinds = new Set<SnapshotKind>(["own_site", "yelp", "google_business_profile"]);
const kinds = new Set<unknown>([...ownerKinds, "listicle", "forum", "publisher", "other"]);
const sourceLimit = 2500;
const snippetLimit = 750;
const pageHeading = "\n\nFetched page text\n";

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";

function cap(text: string, limit: number): string {
  return text.slice(0, limit).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
}

function organicMarkdown(snippet: string, page?: string): string {
  return page ? snippet + pageHeading + page : snippet;
}

export function canonicalOrganicUrl(input: unknown): string | undefined {
  const address = clean(input);
  if (!/^https?:\/\//i.test(address)) return;
  try {
    const url = new URL(address);
    if (url.username || url.password) return;
    const host = url.hostname.replace(/\.$/, "");
    if (!/^[a-z\d-]+(?:\.[a-z\d-]+)+$/.test(host) ||
        /\.(?:localhost|local|internal)$/.test(host) || /^[\d.]+$/.test(host)) return;
    url.hostname = host;
    if (host === "request.usestring.ai" && /^\/v1\/search\/link(?:\/|$)/.test(url.pathname)) return;
    if (host === "goo.gl" || host === "maps.app.goo.gl" || isGoogleDirectionsUrl(url) ||
        (/^(?:www\.)?google\.[a-z.]+$/.test(host) && url.pathname === "/url")) return;
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

function timestamp(input: unknown): string | undefined {
  const value = clean(input);
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
      Number.isFinite(Date.parse(value))) return value;
}

function coordinates(input: unknown) {
  const value = record(input);
  if (!value) return;
  const { latitude, longitude, radius } = value;
  if (typeof latitude === "number" && Math.abs(latitude) <= 90 &&
      typeof longitude === "number" && Math.abs(longitude) <= 180 &&
      (radius === undefined || (typeof radius === "number" && radius >= 0 && Number.isFinite(radius)))) {
    return { latitude, longitude, radius };
  }
}

function pageAnnotations(input: unknown) {
  const annotations = new Map<string, { kind: SnapshotKind; business_id?: string }>();
  if (input === undefined) return annotations;
  if (!Array.isArray(input)) throw new Error("Organic manifest pages must be an array");
  for (const entry of input) {
    const page = record(entry);
    const url = canonicalOrganicUrl(page?.url);
    const kind = page?.kind as SnapshotKind;
    const business_id = clean(page?.business_id);
    if (!url || !kinds.has(kind) || annotations.has(url) ||
        (page?.business_id !== undefined && !business_id) || (kind === "own_site" && !business_id)) {
      throw new Error("Organic manifest pages need distinct public URLs, valid kinds and a business_id for own_site");
    }
    annotations.set(url, { kind, ...(business_id && { business_id }) });
  }
  return annotations;
}

/** Freeze only the evidence found in a saved ordinary Google search capture. */
export function prepareOrganic(id: string, prompts: unknown, searches: unknown, pages?: unknown) {
  if (!clean(id) || !Array.isArray(prompts) || !prompts.length) {
    throw new Error("Organic preparation needs a set ID and a nonempty Prompt[]");
  }
  const captures = record(searches);
  if (!captures) throw new Error("Organic searches must be an object keyed by prompt ID");
  const annotations = pageAnnotations(pages);
  const set: SnapshotSet = { id, context: Object.create(null), snapshots: {} };
  const coverage = [];

  for (const value of prompts) {
    const prompt = record(value);
    const promptId = clean(prompt?.id);
    if (!promptId || promptId !== prompt?.id || !clean(prompt.text) || Object.hasOwn(set.context, promptId)) {
      throw new Error("Organic preparation needs distinct prompt IDs and nonempty prompt text");
    }
    const capture = Object.hasOwn(captures, promptId) ? record(captures[promptId]) : undefined;
    if (!capture) throw new Error(`Missing search capture for prompt "${promptId}"`);
    if (clean(capture.query) !== clean(prompt.text)) throw new Error(`Query mismatch for prompt "${promptId}"`);
    const { results, places } = capture;
    const fetched_at = timestamp(capture.fetched_at);
    const location = clean(capture.location);
    const coords = coordinates(capture.coordinates);
    if (!fetched_at || (!location && !coords) ||
        (capture.coordinates != null && !coords) || !Array.isArray(results) || !Array.isArray(places)) {
      throw new Error(`Search capture for "${promptId}" needs an ISO timestamp, location or coordinates, and results and places arrays`);
    }

    const ids: string[] = [];
    set.context[promptId] = ids;
    const add = (url: string, markdown: string, retrieval: NonNullable<Snapshot["retrieval"]>) => {
      const snapshotId = createHash("sha256")
        .update(JSON.stringify([promptId, retrieval.channel, retrieval.rank, url])).digest("hex");
      const annotation = retrieval.channel === "organic" ? annotations.get(url) : undefined;
      set.snapshots[snapshotId] = {
        id: snapshotId, url, fetched_at, markdown, retrieval,
        ...annotation, kind: annotation?.kind ?? listingKind(url) ?? "other",
      };
      ids.push(snapshotId);
    };

    const seen = new Set<string>();
    let fetchedPages = 0;
    let skippedResults = 0;
    let invalidPageTimestamps = 0;
    for (const [index, value] of results.entries()) {
      if (seen.size === 8) break;
      const result = record(value);
      const url = canonicalOrganicUrl(result?.url);
      const title = clean(result?.title);
      const snippet = clean(result?.snippet);
      if (!url || seen.has(url) || (!title && !snippet)) {
        skippedResults++;
        continue;
      }
      const searchSnippet = cap(["Search result snippet", cap(title, 250), snippet].filter(Boolean).join("\n"), snippetLimit);
      const pageText = cap(clean(result?.page_text), sourceLimit);
      const pageTime = timestamp(result?.page_fetched_at);
      if (result?.page_fetched_at != null && !pageTime) invalidPageTimestamps++;
      seen.add(url);
      if (pageText) fetchedPages++;
      add(url, organicMarkdown(searchSnippet, pageText), {
        channel: "organic", rank: index + 1, snippet: searchSnippet,
        ...(pageText && { page: { markdown: pageText, ...(pageTime && { fetched_at: pageTime }) } }),
      });
    }

    let localCards = 0;
    let skippedPlaces = 0;
    for (const [index, value] of places.entries()) {
      if (localCards === 3) break;
      const place = record(value);
      const url = canonicalOrganicUrl(place?.mapsUrl) ?? canonicalOrganicUrl(place?.url);
      const name = clean(place?.name);
      if (!url || !name) {
        skippedPlaces++;
        continue;
      }
      const markdown = ["Local place snippet", name, clean(place?.address), clean(place?.category)]
        .filter(Boolean).join("\n");
      add(url, cap(markdown, sourceLimit), { channel: "local_pack", rank: index + 1 });
      localCards++;
    }

    coverage.push({
      prompt: promptId, query: clean(capture.query), fetched_at, location: location || undefined, coordinates: coords,
      organic: seen.size, fetchedPages, localCards, skippedResults, skippedPlaces, invalidPageTimestamps,
    });
  }
  return { set, coverage };
}

function editable(snapshot: Snapshot) {
  return snapshot.retrieval?.channel === "organic" && snapshot.retrieval.page !== undefined &&
    ownerKinds.has(snapshot.kind) && !!snapshot.business_id;
}

/** Apply an in-place page edit to each fetched copy while keeping query-specific evidence. */
export function editOrganicSnapshots(set: SnapshotSet, original: Snapshot, markdown: string, newSetId: string): SnapshotSet {
  const source = Object.hasOwn(set.snapshots, original.id) ? set.snapshots[original.id] : undefined;
  if (!source || source.url !== original.url || source.business_id !== original.business_id || !editable(source) ||
      !Object.values(set.context).some((ids) => ids.includes(source.id))) {
    throw new Error("Organic edits require a fetched owner page in the frozen context");
  }
  const snapshots = { ...set.snapshots };
  const replacements = new Map<string, string>();
  const context = Object.fromEntries(Object.entries(set.context).map(([promptId, ids]) => [
    promptId,
    ids.map((id) => {
      if (replacements.has(id)) return replacements.get(id)!;
      const page = Object.hasOwn(set.snapshots, id) ? set.snapshots[id] : undefined;
      if (!page || page.url !== source.url || page.business_id !== source.business_id || page.kind !== source.kind ||
          page.retrieval?.channel !== "organic" || !page.retrieval.page) return id;
      const editedId = `${id}~edit`;
      const editedText = cap(markdown.trim(), sourceLimit);
      snapshots[editedId] = {
        ...page, id: editedId, edited_from: id,
        markdown: organicMarkdown(page.retrieval.snippet, editedText),
        retrieval: { ...page.retrieval, page: { ...page.retrieval.page, markdown: editedText } },
      };
      replacements.set(id, editedId);
      return editedId;
    }),
  ]));
  return { id: newSetId, context, snapshots };
}

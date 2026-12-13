import { createHash } from "node:crypto";
import { fetchMarkdown, hasStringKey, searchGoogle } from "../engines/string.js";
import { resolveStringSearchLink, type PrepareOptions, type StringClients } from "./prepare.js";
import { canonicalOrganicUrl, observationId, searchGeography } from "./organic.js";
import { snapshotCache, type SnapshotCache } from "./snapshot-cache.js";
import type { Prompt } from "../shared/types.js";

type Where = PrepareOptions["where"];
export type CaptureOptions = { where: Where; cache?: PrepareOptions["cache"] };
type SearchRow = { title?: string; snippet?: string; url?: string };
type Place = { name?: string; category?: string; address?: string; url?: string; mapsUrl?: string };

async function publicDestination(raw: string | undefined, client: StringClients) {
  if (!raw) return;
  try {
    let url = new URL(raw);
    if (url.hostname === "request.usestring.ai") {
      const resolved = await (client.resolveSearchLink ?? resolveStringSearchLink)(raw);
      if (!resolved) return;
      url = new URL(resolved);
    }
    if (!["https:", "http:"].includes(url.protocol) || url.hostname === "request.usestring.ai" || url.username || url.password) return;
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|ved$|sa$)/i.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return canonicalOrganicUrl(url.href);
  } catch {
    return undefined;
  }
}

/** Bound page evidence uniformly. Search titles, snippets and place cards remain separate. */
export function readableExcerpt(markdown: string) {
  const lines = markdown.split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !/^(?:!\[|\{\s*"@context"|skip to|accept all|manage cookies|javascript is disabled)/i.test(s))
    .map(s => s.replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim())
    .filter(s => s.length >= 3 && s.length < 1700);
  const text = [...new Set(lines)].join("\n").slice(0, 2500);
  return /^(just a moment|access to this page has been denied|please enable js and disable any ad blocker|forbidden|attention required)/i.test(text) ? "" : text;
}

function rankedSearch(cache: SnapshotCache, prompt: Prompt, where: Where, observation: string | undefined, string: StringClients) {
  return cache.read({ type: "ordinary-ranked-v1", query: prompt.text, where, observation }, async () => {
    const raw = await string.searchGoogle(prompt.text, where) as { results?: SearchRow[]; places?: Place[]; zeroResults?: boolean };
    if (!Array.isArray(raw?.results) && !(raw?.results == null && (raw?.zeroResults === true || raw?.places?.length))) {
      throw new Error("String search returned no ranked results, places or zero-result receipt");
    }
    return { results: (raw.results ?? []).slice(0, 8), places: (raw.places ?? []).slice(0, 3) };
  });
}

const directString: StringClients = {
  fetchMarkdown, resolveSearchLink: resolveStringSearchLink,
  searchGoogle(query, where) {
    if (!hasStringKey()) throw new Error("Located organic search needs a signed-in String connection or STRING_API_KEY");
    return searchGoogle(query, where);
  },
};

export async function captureOrganic(
  prompts: Prompt[], options: CaptureOptions,
  client?: StringClients,
  run?: number,
) {
  const where = searchGeography(options.where);
  const string = client ?? directString;
  if (!Array.isArray(prompts) || prompts.some(p => !p.id?.trim() || !p.text?.trim()) || new Set(prompts.map(p => p.id)).size !== prompts.length) {
    throw new Error("Provide distinct prompts with IDs and queries for organic search");
  }
  const cache = snapshotCache(options.cache);
  const entries = await Promise.all(prompts.map(async prompt => {
    const observation = run === undefined ? undefined : observationId(cache.batch, prompt.id, prompt.text, where, run);
    const search = await rankedSearch(cache, prompt, where, observation, string);
    const destination = async (url?: string) => {
      if (!url?.startsWith("https://request.usestring.ai/")) return publicDestination(url, string);
      const key = createHash("sha256").update(url).digest("hex");
      const result = await cache.read({ type: "ordinary-destination-v1", key }, async () => {
        // A short-lived relay failure may recover on a second metadata request.
        return await publicDestination(url, string) ?? await publicDestination(url, string) ?? null;
      });
      if (result.value) return result.value;
      // Retry metadata with GET when a HEAD-only relay failed. Keep both observations for replay.
      if (client?.resolveSearchLink && client.resolveSearchLink !== resolveStringSearchLink) return undefined;
      const fallback = await cache.read({ type: "ordinary-relay-get-v1", key }, async () =>
        await publicDestination(url, { ...string, resolveSearchLink: address => resolveStringSearchLink(address,
          (input, init) => fetch(input, { ...init, method: "GET" })) }) ?? null);
      return fallback.value ?? undefined;
    };
    const ranked = await Promise.all(search.value.results.map(async hit => ({
      title: hit.title, snippet: hit.snippet ?? "", url: await destination(hit.url),
    })));
    const places = await Promise.all(search.value.places.map(async p => ({
      name: p.name, category: p.category, address: p.address,
      url: await destination(p.url), mapsUrl: await destination(p.mapsUrl),
    })));
    const results = await Promise.all(ranked.map(async (row, rank) => {
      if (!row.url || rank >= 3) return row;
      const url = row.url;
      const page = await cache.read({ type: "organic-evidence-page-v2", url }, async () => {
        // Freeze unavailable pages as well so an offline replay retains their search snippets.
        try {
          const response = await string.fetchMarkdown(url, {});
          const text = response.status === 200 ? readableExcerpt(response.markdown) : "";
          return { text, status: text ? "ok" : response.status === 200 ? "unreadable" : `http_${response.status}` };
        } catch {
          return { text: "", status: "unavailable" };
        }
      });
      return page.value.text
        ? { ...row, page_text: page.value.text, page_fetched_at: page.saved_at }
        : { ...row, page_status: page.value.status };
    }));
    return [prompt.id, {
      query: prompt.text, ...where, observation, run, fetched_at: search.saved_at,
      results, places,
    }] as const;
  }));
  return Object.fromEntries(entries);
}

/** Revisit every question once per round. The remote query contains only its text and geography. */
export async function captureOrganicSlots(prompts: Prompt[], options: CaptureOptions & { orders: number }, client?: StringClients) {
  const cache = snapshotCache(options.cache);
  const batch = cache.batch;
  const where = searchGeography(options.where);
  if (!Number.isSafeInteger(options.orders) || options.orders < 1) throw new Error("Provide positive integer orders");
  if (!prompts.length || new Set(prompts.map(p => p.id)).size !== prompts.length ||
      prompts.some(p => !p.id?.trim() || !p.text?.trim())) throw new Error("Provide distinct approved prompts");
  const failures = new Map<string, string>();
  // Persist the ranked observations first. Slow publisher reads cannot space out or reorder the search rounds.
  for (let run = 0; run < options.orders; run++) {
    await Promise.all(prompts.map(async prompt => {
      const id = observationId(batch, prompt.id, prompt.text, where, run);
      try {
        await rankedSearch(cache, prompt, where, id, client ?? directString);
      } catch (e) {
        failures.set(id, e instanceof Error ? e.message : "Organic search failed");
      }
    }));
  }
  const slots = [];
  for (let run = 0; run < options.orders; run++) {
    for (let start = 0; start < prompts.length; start += 3) {
      slots.push(...await Promise.all(prompts.slice(start, start + 3).map(async prompt => {
        const key = { prompt: prompt.id, query: prompt.text, run, observation: observationId(batch, prompt.id, prompt.text, where, run) };
        if (failures.has(key.observation)) return { ...key, status: "error", error: failures.get(key.observation) };
        try {
          const captures = await captureOrganic([prompt], options, client, run);
          return { ...captures[prompt.id]!, ...key, status: "ok" };
        } catch (e) {
          return { ...key, status: "error", error: e instanceof Error ? e.message : "Organic capture failed" };
        }
      })));
    }
  }
  return { format: "organic-slots-v1", batch, where, orders: options.orders, slots };
}

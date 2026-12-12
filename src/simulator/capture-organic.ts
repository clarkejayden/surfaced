import { fetchMarkdown, searchGoogle } from "../engines/string.js";
import { resolveStringSearchLink, type PrepareOptions, type StringClients } from "./prepare.js";
import { canonicalOrganicUrl } from "./organic.js";
import { snapshotCache } from "./snapshot-cache.js";
import type { Prompt } from "../shared/types.js";

type Where = PrepareOptions["where"];
type CaptureOptions = { where: Where; cache?: PrepareOptions["cache"] };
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
function readableExcerpt(markdown: string) {
  const lines = markdown.split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !/^(?:!\[|\{\s*"@context"|skip to|accept all|manage cookies|javascript is disabled)/i.test(s))
    .map(s => s.replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim())
    .filter(s => s.length >= 3 && s.length < 1700);
  const text = [...new Set(lines)].join("\n").slice(0, 2500);
  return /^(just a moment|access to this page has been denied|please enable js and disable any ad blocker|forbidden|attention required)/i.test(text) ? "" : text;
}

export async function captureOrganic(
  prompts: Prompt[], options: CaptureOptions,
  client: StringClients = { fetchMarkdown, searchGoogle, resolveSearchLink: resolveStringSearchLink },
) {
  const { where } = options;
  if (!where?.location?.trim() && !where?.coordinates) throw new Error("Provide the search location or coordinates");
  if (!Array.isArray(prompts) || prompts.some(p => !p.id?.trim() || !p.text?.trim()) || new Set(prompts.map(p => p.id)).size !== prompts.length) {
    throw new Error("Provide distinct prompts with IDs and queries for organic search");
  }
  const cache = snapshotCache(options.cache);
  const entries = await Promise.all(prompts.map(async prompt => {
    const search = await cache.read({ type: "organic-evidence-search-v1", query: prompt.text, where }, async () => {
      const raw = await client.searchGoogle(prompt.text, where) as { results?: SearchRow[]; places?: Place[] };
      if (!Array.isArray(raw?.results)) throw new Error("String search returned no organic results array");
      const results = await Promise.all(raw.results.slice(0, 8).map(async hit => ({
        title: hit.title, snippet: hit.snippet ?? "", url: await publicDestination(hit.url, client),
      })));
      const places = await Promise.all((raw.places ?? []).slice(0, 3).map(async p => ({
        name: p.name, category: p.category, address: p.address,
        url: await publicDestination(p.url, client), mapsUrl: await publicDestination(p.mapsUrl, client),
      })));
      return { results, places };
    });
    const results = await Promise.all(search.value.results.map(async (row, rank) => {
      if (!row.url || rank >= 3) return row;
      const url = row.url;
      const page = await cache.read({ type: "organic-evidence-page-v1", url }, async () => {
        // Freeze unavailable pages as well so an offline replay retains their search snippets.
        try {
          const response = await client.fetchMarkdown(url, {});
          return response.status === 200 ? readableExcerpt(response.markdown) : "";
        } catch {
          return "";
        }
      });
      return page.value
        ? { ...row, page_text: page.value, page_fetched_at: page.saved_at }
        : { ...row, page_status: "unavailable" };
    }));
    return [prompt.id, {
      query: prompt.text, ...where, fetched_at: search.saved_at,
      results: results.filter(row => row.url), places: search.value.places,
    }] as const;
  }));
  return Object.fromEntries(entries);
}

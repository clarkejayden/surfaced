/**
 * Ordinary-search evidence for the ChatGPT lane, from ChatGPT's own searches.
 *
 * capture-organic reads Google's results, which suits Google AI Mode. Real ChatGPT
 * searches its own sources: of the 494 pages it cited in Quad's audit, 8 were among
 * the Google pages, and 9% of the businesses it named appeared on them. This capture
 * asks OpenAI's web search tool each question (the tool, model and location the real
 * ChatGPT audit uses, engines/chatgpt.ts) and keeps every source the search consulted,
 * not only the cited ones, in the order it read them: pages it opened first, then the
 * search results. Up to 8 per question are fetched through String (bounded like
 * capture-organic) and written as an organic-slots-v1 batch, so prepare-organic, the
 * simulator, editOrganicPage and the lift tests work on it unchanged.
 *
 * The capture never asks for an answer to be scored: it records sources only. The
 * search does not return snippets, so every kept source carries its page text; a
 * source whose page cannot be read is kept with its title only, like a Google result
 * without a body.
 */
import { fetchMarkdown, hasStringKey } from "../engines/string.js";
import { NYC, type ChatGptLocation } from "../engines/chatgpt.js";
import { openAIModel } from "../shared/openai-model.js";
import type { Prompt } from "../shared/types.js";
import { providerUrl } from "../util/providers.js";
import { readableExcerpt } from "./capture-organic.js";
import { canonicalOrganicUrl, observationId, searchGeography } from "./organic.js";
import type { PrepareOptions } from "./prepare.js";
import { snapshotCache } from "./snapshot-cache.js";

type Where = PrepareOptions["where"];
export const MAX_SOURCES = 8;

export interface ChatGptSearch {
  queries: string[];
  /** Pages the search opened, then every other result it returned, deduplicated, in order. */
  sources: string[];
  /**
   * Pages the answer cited, in order. Unlike `sources`, these are pages the answer used:
   * the search's results can lead with news-partner pages unrelated to the question.
   */
  cited?: string[];
}

export interface ChatGptCaptureClients {
  search(query: string, location: ChatGptLocation): Promise<ChatGptSearch>;
  fetchMarkdown(url: string): Promise<{ status: number; markdown: string }>;
}

type SearchAction = { type?: string; query?: string; queries?: string[]; url?: string; sources?: Array<{ type?: string; url?: string }> };

/** The sources one OpenAI web search consulted: opened pages first, then results. */
type OutputItem = { type?: string; status?: string; action?: SearchAction; content?: Array<{ annotations?: Array<{ type?: string; url?: string }> }> };

export function searchSources(output: OutputItem[]): ChatGptSearch {
  const opened: string[] = [], listed: string[] = [], queries: string[] = [], citedRaw: string[] = [];
  for (const item of output) {
    if (item.type === "message") {
      for (const c of item.content ?? []) for (const a of c.annotations ?? []) if (a.type === "url_citation" && a.url) citedRaw.push(a.url);
      continue;
    }
    if (item.type !== "web_search_call" || !item.action) continue;
    const a = item.action;
    if (a.type === "search") {
      for (const q of a.queries ?? (a.query ? [a.query] : [])) if (!queries.includes(q)) queries.push(q);
      for (const s of a.sources ?? []) if (s.url) listed.push(s.url);
    } else if (a.type === "open_page" && a.url) {
      opened.push(a.url);
    }
  }
  const clean = (list: string[]) => {
    const out: string[] = [];
    for (const raw of list) {
      let url: string | undefined;
      try {
        const u = new URL(raw);
        for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(k)) u.searchParams.delete(k);
        url = canonicalOrganicUrl(u.href);
      } catch {
        url = undefined;
      }
      if (url && !out.includes(url)) out.push(url);
    }
    return out;
  };
  return { queries, sources: clean([...opened, ...listed]), cited: clean(citedRaw) };
}

export async function openAiSearch(query: string, location: ChatGptLocation): Promise<ChatGptSearch> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new Error("ChatGPT capture needs OPENAI_API_KEY");
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(providerUrl("openai", "/responses"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: openAIModel(),
          tools: [{ type: "web_search", external_web_access: true, user_location: { type: "approximate", ...location } }],
          tool_choice: "required",
          include: ["web_search_call.action.sources"],
          input: query,
        }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`OpenAI web search HTTP ${res.status}`);
      const raw = (await res.json()) as { status?: string; output?: OutputItem[] };
      if (raw.status !== "completed") throw new Error("OpenAI did not complete the search");
      const found = searchSources(raw.output ?? []);
      if (!found.sources.length) throw new Error("OpenAI web search returned no sources");
      return found;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    }
  }
  throw last instanceof Error ? last : new Error("OpenAI web search failed");
}

const directClients: ChatGptCaptureClients = {
  search: openAiSearch,
  fetchMarkdown(url) {
    if (!hasStringKey()) throw new Error("Page reads need STRING_API_KEY");
    return fetchMarkdown(url, {});
  },
};

const titleOf = (markdown: string, url: string) =>
  markdown.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim().slice(0, 250) || new URL(url).hostname.replace(/^www\./, "");

/**
 * Capture `orders` independent ChatGPT searches per question as an organic-slots-v1 batch.
 * `where` names the slot geography (it keys the observations); `location` is what the
 * search tool is told, as in the real ChatGPT audit.
 */
export async function captureChatGptSlots(
  prompts: Prompt[],
  options: { where: Where; orders: number; location?: ChatGptLocation; cache?: PrepareOptions["cache"]; concurrency?: number },
  clients: ChatGptCaptureClients = directClients,
) {
  const cache = snapshotCache(options.cache);
  const where = searchGeography(options.where);
  const location = options.location ?? NYC;
  if (!Number.isSafeInteger(options.orders) || options.orders < 1) throw new Error("Provide positive integer orders");
  if (!prompts.length || new Set(prompts.map((p) => p.id)).size !== prompts.length ||
      prompts.some((p) => !p.id?.trim() || !p.text?.trim())) throw new Error("Provide distinct approved prompts");

  const jobs: Array<{ prompt: Prompt; run: number }> = [];
  for (let run = 0; run < options.orders; run++) for (const prompt of prompts) jobs.push({ prompt, run });
  const slots: Array<Record<string, unknown>> = new Array(jobs.length);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const index = next++;
      const { prompt, run } = jobs[index]!;
      const observation = observationId(cache.batch, prompt.id, prompt.text, where, run);
      const key = { prompt: prompt.id, query: prompt.text, run, observation };
      try {
        const search = await cache.read({ type: "chatgpt-sources-v1", query: prompt.text, location, model: openAIModel(), observation },
          () => clients.search(prompt.text, location));
        const results = await Promise.all(search.value.sources.slice(0, MAX_SOURCES).map(async (url) => {
          const page = await cache.read({ type: "organic-evidence-page-v2", url }, async () => {
            try {
              const response = await clients.fetchMarkdown(url);
              const text = response.status === 200 ? readableExcerpt(response.markdown) : "";
              return { text, title: response.status === 200 ? titleOf(response.markdown, url) : "", status: text ? "ok" : response.status === 200 ? "unreadable" : `http_${response.status}` };
            } catch {
              return { text: "", title: "", status: "unavailable" };
            }
          });
          const title = (page.value as { title?: string }).title || titleOf("", url);
          return page.value.text
            ? { title, snippet: "", url, page_text: page.value.text, page_fetched_at: page.saved_at }
            : { title, snippet: "", url, page_status: page.value.status };
        }));
        slots[index] = {
          ...where, ...key, fetched_at: search.saved_at,
          search_queries: search.value.queries, results, places: [], status: "ok",
        };
      } catch (e) {
        slots[index] = { ...key, status: "error", error: e instanceof Error ? e.message : "ChatGPT capture failed" };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 6) }, worker));
  return { format: "organic-slots-v1", batch: cache.batch, where, orders: options.orders, engine: "chatgpt", location, slots };
}

/**
 * ChatGPT with web search (workstream 1, Kian). Decided 2026-12-12: try
 * String's /v1/integrations/chatgpt/answer first, fall back to the OpenAI
 * API's web search with the searcher's location set.
 *
 * - String's endpoint is not in its public spec. Its request body here is a
 *   guess from String's AI visibility skill, so it is opt-in: set
 *   STRING_CHATGPT=1 once someone has checked it with a key (and whether it
 *   takes a location). Any failure falls through to OpenAI.
 * - OpenAI: Responses API with the `web_search` tool and an approximate
 *   `user_location`. Model from OPENAI_MODEL (default below).
 */
import { openAIModel } from "../shared/openai-model.js";
import { fetchOk, withRetry } from "../util/async.js";
import { providerUrl } from "../util/providers.js";

export interface ChatGptCitation {
  url: string;
  title?: string;
  /** The answer text the citation is attached to (OpenAI annotations give its span). */
  quote?: string;
}

export interface ChatGptAnswer {
  text: string;
  citations: ChatGptCitation[];
  via: "string" | "openai";
}

export interface ChatGptLocation {
  city: string;
  region: string;
  country: string; // ISO 3166-1 alpha-2
  timezone?: string;
}

export const NYC: ChatGptLocation = { city: "New York", region: "New York", country: "US", timezone: "America/New_York" };

export const hasChatGpt = () => !!process.env.OPENAI_API_KEY || (process.env.STRING_CHATGPT === "1" && !!process.env.STRING_API_KEY);

async function viaString(query: string, loc: ChatGptLocation): Promise<ChatGptAnswer> {
  const res = await withRetry(() =>
    fetchOk("https://request.usestring.ai/v1/integrations/chatgpt/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.STRING_API_KEY}` },
      body: JSON.stringify({ query, location: `${loc.city}, ${loc.region}, ${loc.country}` }),
      timeoutMs: 120_000,
    }),
  );
  const raw = (await res.json()) as {
    text?: string;
    answer?: string;
    markdown?: string;
    sources?: Array<{ url?: string; title?: string }>;
    citations?: Array<{ url?: string; title?: string }>;
  };
  const text = raw.markdown ?? raw.text ?? raw.answer ?? "";
  if (!text) throw new Error("String ChatGPT endpoint returned no text");
  const cites = (raw.sources ?? raw.citations ?? []).filter((c): c is { url: string; title?: string } => !!c.url);
  return { text, citations: cites.map((c) => ({ url: c.url, title: c.title })), via: "string" };
}

interface OpenAiResponse {
  status?: string;
  output?: Array<{
    type: string;
    status?: string;
    action?: { type: string };
    content?: Array<{
      type: string;
      text?: string;
      annotations?: Array<{ type: string; url?: string; title?: string; start_index?: number; end_index?: number }>;
    }>;
  }>;
}

async function viaOpenAi(query: string, loc: ChatGptLocation, attempts?: number): Promise<ChatGptAnswer> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("ChatGPT: set OPENAI_API_KEY (or STRING_CHATGPT=1 with a String key)");
  const res = await withRetry(() =>
    fetchOk(providerUrl("openai", "/responses"), {
      method: "POST",
      ...(attempts === 1 && { redirect: "error" }),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: openAIModel(),
        tools: [{ type: "web_search", external_web_access: true, user_location: { type: "approximate", ...loc } }],
        tool_choice: "required",
        input: query,
      }),
      timeoutMs: 120_000,
    }), attempts,
  );
  const raw = (await res.json()) as OpenAiResponse;
  if (raw.status !== "completed") throw new Error("OpenAI did not complete the ChatGPT audit answer");
  const output = raw.output ?? [];
  if (!output.some((item) => item.type === "web_search_call" &&
      item.status === "completed" && item.action?.type === "search")) {
    throw new Error("OpenAI ChatGPT audit returned no completed web search");
  }
  let text = "";
  const citations: ChatGptCitation[] = [];
  for (const item of output) {
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type !== "output_text" || !part.text) continue;
      const offset = text.length;
      text += part.text;
      for (const a of part.annotations ?? []) {
        if (a.type !== "url_citation" || !a.url) continue;
        const quote =
          a.start_index !== undefined && a.end_index !== undefined
            ? sentenceAround(text, offset + a.start_index)
            : undefined;
        citations.push({ url: stripUtm(a.url), title: a.title, quote });
      }
    }
  }
  if (!text.trim()) throw new Error("OpenAI ChatGPT audit returned no answer text");
  return { text, citations, via: "openai" };
}

/** The sentence (or list item) that contains `index`, for citation context. */
function sentenceAround(text: string, index: number): string {
  const before = text.slice(0, index);
  const start = Math.max(before.lastIndexOf("\n"), before.search(/[.!?]\s[^.!?]*$/) + 1, 0);
  const endRel = text.slice(index).search(/\n|[.!?](\s|$)/);
  const end = endRel < 0 ? text.length : index + endRel + 1;
  return text.slice(start, end).trim();
}

/** OpenAI appends ?utm_source=openai to cited URLs; drop it so URLs match other sources. */
export function stripUtm(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

export async function askChatGpt(query: string, loc: ChatGptLocation = NYC, attempts?: number): Promise<ChatGptAnswer> {
  if (process.env.STRING_CHATGPT === "1" && process.env.STRING_API_KEY) {
    try {
      return await viaString(query, loc);
    } catch (err) {
      if (!process.env.OPENAI_API_KEY) throw err;
    }
  }
  return viaOpenAi(query, loc, attempts);
}

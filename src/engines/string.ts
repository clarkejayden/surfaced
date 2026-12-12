/**
 * Minimal String Web Access client. Kian (workstream 1) owns this file; extend
 * or replace freely. Request fields come from String's OpenAPI spec
 * (https://usestring.ai/openapi.json); response fields for AI Mode come from
 * String's AI visibility skill and should be checked against a real response.
 */
const BASE = "https://request.usestring.ai/v1";

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const key = process.env.STRING_API_KEY;
  if (key) h.Authorization = `Bearer ${key}`; // keyless works for basic fetch/search only
  return h;
}

async function post(path: string, body: unknown): Promise<Response> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`String ${path} failed: HTTP ${res.status} ${await res.text()}`);
  return res;
}

/** Fetch a page as Markdown. Check `status` (the destination site's status): >= 400 is a failed read. */
export async function fetchMarkdown(url: string, opts: { executeJS?: boolean } = {}) {
  const res = await post("/fetch", { url, format: "markdown", ...opts });
  const status = Number(res.headers.get("x-status-code") ?? res.status);
  return { url, status, markdown: await res.text() };
}

export interface Coordinates {
  latitude: number;
  longitude: number;
  radius?: number; // meters
}

export interface AiModeAnswer {
  text: string;
  cited_urls: string[];
  raw: unknown;
}

/** Ask Google AI Mode, placed at the venue. Needs an API key (location is not a keyless field). */
export async function askAiMode(query: string, where: { location?: string; coordinates?: Coordinates }) {
  const res = await post("/search", { query, engine: "google_ai_mode", ...where });
  const raw = (await res.json()) as { aiMode?: { text?: string; sources?: Array<{ url?: string }> } };
  const answer: AiModeAnswer = {
    text: raw.aiMode?.text ?? "",
    // Some source URLs are String redirect wrappers; resolve them before scoring (see the skill).
    cited_urls: (raw.aiMode?.sources ?? []).map((s) => s.url).filter((u): u is string => !!u),
    raw,
  };
  return answer;
}

/** Ordinary Google results plus the local pack (`places`), placed at the venue. */
export async function searchGoogle(query: string, where: { location?: string; coordinates?: Coordinates }) {
  const res = await post("/search", { query, engine: "google", ...where });
  return res.json() as Promise<unknown>;
}

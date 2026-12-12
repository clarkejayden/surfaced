/**
 * One call shape for both engines, cached in cache/real so the demo can run
 * with CACHE_ONLY=1. Every answer keeps its citations with the quoted passage,
 * which is what paragraph tracing and the "What AI says" screen use.
 */
import { cached } from "../cache/cache.js";
import { openAIModel } from "../shared/openai-model.js";
import type { EngineId } from "../shared/types.js";
import { askChatGpt, hasChatGpt, NYC, stripUtm } from "./chatgpt.js";
import { askAiMode, hasStringKey, stripHighlights, type Coordinates } from "./string.js";

export interface Citation {
  url: string;
  title?: string;
  /** The passage the engine quoted (AI Mode) or the answer sentence it backs (ChatGPT). */
  snippet?: string;
}

export interface EngineAnswer {
  engine: EngineId;
  query: string;
  run: number;
  /** Markdown when the engine gives it, else plain text. */
  text: string;
  citations: Citation[];
  /** Places the engine itself listed (AI Mode's place cards). */
  places: Array<{ name: string; url?: string; address?: string }>;
  fetched_at: string;
}

export interface AreaSpec {
  location: string;
  coordinates: Coordinates;
}

export function engineAvailable(engine: EngineId): boolean {
  return engine === "google_ai_mode" ? hasStringKey() : hasChatGpt();
}

export interface AskOptions {
  /** How many times to try a ChatGPT answer that comes back without a web search. */
  chatGptAttempts?: number;
  /**
   * Marks a re-check: joins the cache key, so the engine is asked again instead
   * of replaying an earlier answer. Without it a re-check could never show a change.
   */
  asOf?: string;
}

/** The cache key for one answer. `run` and `asOf` keep repeats and re-checks separate. */
export function answerCacheKey(engine: EngineId, query: string, area: AreaSpec, run: number, asOf?: string) {
  const key = { v: 1, engine, query, location: area.location, coordinates: area.coordinates, run, ...(asOf ? { asOf } : {}) };
  // Older ChatGPT answers may predate the required search or use a different model.
  return engine === "chatgpt" ? { ...key, v: 2, model: openAIModel(), stringChatGpt: process.env.STRING_CHATGPT === "1" } : key;
}

/** Ask one engine once. `run` is part of the cache key, so repeats are separate answers. */
export async function askEngine(engine: EngineId, query: string, area: AreaSpec, run: number, opts: AskOptions = {}): Promise<EngineAnswer> {
  const { chatGptAttempts } = opts;
  const cacheKey = answerCacheKey(engine, query, area, run, opts.asOf);
  const answer = await cached("real", cacheKey, async (): Promise<EngineAnswer> => {
    const fetched_at = new Date().toISOString();
    if (engine === "google_ai_mode") {
      const a = await askAiMode(query, { location: area.location, coordinates: area.coordinates });
      return {
        engine,
        query,
        run,
        text: a.markdown || a.text,
        citations: a.sources
          .filter((s): s is typeof s & { url: string } => !!s.url)
          .map((s) => ({ url: s.url, title: s.title, snippet: s.snippet })),
        places: a.places.map((p) => ({ name: p.name, url: p.url, address: p.address })),
        fetched_at,
      };
    }
    const a = await askChatGpt(query, NYC, chatGptAttempts);
    return {
      engine,
      query,
      run,
      text: a.text,
      citations: a.citations.map((c) => ({ url: stripUtm(c.url), title: c.title, snippet: c.quote })),
      places: [],
      fetched_at,
    };
  });
  // Answers cached before highlight markers were stripped get cleaned here too.
  return { ...answer, text: stripHighlights(answer.text) };
}

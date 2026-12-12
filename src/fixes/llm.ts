/**
 * Rewriters for the two LLM strategies (content improvement, authoritative tone).
 *
 * GPT is the default (team decision, 2026-12-12): 2a simulates Google AI Mode with
 * Claude Haiku, so a Claude rewriter would be scored by its own model family and
 * could learn Claude's taste instead of what helps real engines (Kian's question 9).
 * Claude stays available with REWRITE_LLM=claude. Note the reverse risk when the
 * simulated target is chatgpt (GPT): prefer Claude for rewrites aimed at that run.
 *
 * No key is added to the repo; both read the team's existing server-side
 * credentials. rewriterFromEnv() returns undefined when nothing is configured,
 * so 2b falls back to the two template strategies and nothing breaks.
 *
 * Every rewrite is cached by (provider, model, prompt), so a demo replays the
 * exact text the owner approved; CACHE_ONLY=1 turns a cache miss into an error.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { cached } from "../cache/cache.js";
import type { LlmRewriter } from "./strategies.js";
import { providerUrl } from "../util/providers.js";

export const DEFAULT_CLAUDE_REWRITE_MODEL = "claude-opus-5-5";
/** REWRITE_MODEL selects the workstream 2b rewriter model. */
export const DEFAULT_GPT_REWRITE_MODEL = "gpt-4.1";

export class RewriteRefusedError extends Error {}

type ChatCompletion = {
  choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
};

/** GPT through OpenAI Chat Completions, the same API the 2a simulator calls. `fetchFn` is for tests. */
export function gptRewriter(
  opts: { apiKey?: string; model?: string; fetchFn?: typeof fetch; cache?: boolean } = {},
): LlmRewriter {
  const model = opts.model ?? DEFAULT_GPT_REWRITE_MODEL;
  const doFetch = opts.fetchFn ?? fetch;

  const call = async (prompt: { system: string; user: string }): Promise<string> => {
    const key = (opts.apiKey ?? process.env.OPENAI_API_KEY)?.trim();
    if (!key) throw new Error("Missing OPENAI_API_KEY for the GPT rewriter");
    const response = await doFetch(providerUrl("openai", "/chat/completions"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        temperature: 0,
        max_completion_tokens: 4000,
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) throw new Error(`GPT rewriter HTTP ${response.status}`);
    const choice = ((await response.json()) as ChatCompletion).choices?.[0];
    if (choice?.message?.refusal) throw new RewriteRefusedError(`Rewrite declined: ${choice.message.refusal}`);
    if (choice?.finish_reason === "length") throw new Error("Rewrite cut off at max_completion_tokens");
    const text = choice?.message?.content?.trim();
    if (!text) throw new Error("Rewrite came back empty");
    return text;
  };

  return opts.cache === false
    ? call
    : (prompt) => cached("rewrites", { provider: "openai", model, prompt }, () => call(prompt));
}

/** The subset of the SDK client this module calls, so tests can pass a fake. */
export interface MessagesClient {
  beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } };
}

export function claudeRewriter(
  opts: { client?: MessagesClient; model?: string; effort?: "low" | "medium" | "high"; cache?: boolean } = {},
): LlmRewriter {
  const model = opts.model ?? DEFAULT_CLAUDE_REWRITE_MODEL;
  const effort = opts.effort ?? "medium";
  let client = opts.client;

  const call = async (prompt: { system: string; user: string }): Promise<string> => {
    // Loaded on first use, through a variable so bundlers leave it out: the SDK is
    // ~1.2 MB and only REWRITE_LLM=claude needs it. Bundling it into Netlify Server
    // kept the server from starting within its 10 s limit.
    const sdk: string = "@anthropic-ai/sdk";
    client ??= new ((await import(sdk)) as typeof import("@anthropic-ai/sdk")).default();
    const res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      // Rewriting one page is a short, well-specified task.
      output_config: { effort },
      // If a safety classifier declines, the API re-runs the request on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }],
    });
    if (res.stop_reason === "refusal") {
      throw new RewriteRefusedError(`Rewrite declined (${res.stop_details?.category ?? "no category"})`);
    }
    if (res.stop_reason === "max_tokens") throw new Error("Rewrite cut off at max_tokens");
    const text = res.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    if (!text) throw new Error("Rewrite came back empty");
    return text;
  };

  return opts.cache === false ? call : (prompt) => cached("rewrites", { provider: "anthropic", model, effort, prompt }, () => call(prompt));
}

/**
 * The configured rewriter, or undefined.
 * - REWRITE_LLM=off: always undefined.
 * - REWRITE_LLM=claude: Claude, with whatever credentials the SDK finds (e.g. `ant auth login`).
 * - REWRITE_LLM=gpt, or unset: GPT when OPENAI_API_KEY is set, otherwise undefined.
 *   Claude is never picked silently, because of the same-family risk above.
 * REWRITE_MODEL overrides the model.
 */
export function rewriterFromEnv(env: NodeJS.ProcessEnv = process.env): LlmRewriter | undefined {
  const mode = env.REWRITE_LLM?.trim().toLowerCase() || "gpt";
  const model = env.REWRITE_MODEL?.trim() || undefined;
  if (mode === "off") return undefined;
  if (mode === "claude") return claudeRewriter({ model });
  if (mode !== "gpt") throw new Error(`REWRITE_LLM must be gpt, claude or off, not "${mode}"`);
  if (!env.OPENAI_API_KEY?.trim()) return undefined;
  return gptRewriter({ apiKey: env.OPENAI_API_KEY, model });
}

/**
 * Claude as the rewriter for the two LLM strategies (content improvement,
 * authoritative tone). Only the rewriter: simulation uses Gemini and GPT (2a).
 *
 * No key is added to the repo. The client reads credentials the standard way
 * (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile).
 * rewriterFromEnv() returns undefined when nothing is configured, so 2b falls
 * back to the two template strategies and nothing breaks.
 *
 * Every rewrite is cached by (model, prompt), so a demo replays the exact text
 * the owner approved; CACHE_ONLY=1 turns a cache miss into an error.
 */
import Anthropic from "@anthropic-ai/sdk";
import { cached } from "../cache/cache.js";
import type { LlmRewriter } from "./strategies.js";

export const DEFAULT_REWRITE_MODEL = "claude-opus-5-5";

/** The subset of the SDK client this module calls, so tests can pass a fake. */
export interface MessagesClient {
  beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } };
}

export class RewriteRefusedError extends Error {}

export function claudeRewriter(
  opts: { client?: MessagesClient; model?: string; effort?: "low" | "medium" | "high"; cache?: boolean } = {},
): LlmRewriter {
  const model = opts.model ?? DEFAULT_REWRITE_MODEL;
  const effort = opts.effort ?? "medium";
  let client = opts.client;

  const call = async (prompt: { system: string; user: string }): Promise<string> => {
    client ??= new Anthropic();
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

  return opts.cache === false ? call : (prompt) => cached("rewrites", { model, effort, prompt }, () => call(prompt));
}

/**
 * The configured rewriter, or undefined.
 * - REWRITE_LLM=off: always undefined.
 * - REWRITE_LLM=claude: use Claude with whatever credentials the SDK finds (e.g. `ant auth login`).
 * - otherwise: use Claude only when ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN is set.
 * REWRITE_MODEL overrides the model.
 */
export function rewriterFromEnv(env: NodeJS.ProcessEnv = process.env): LlmRewriter | undefined {
  const mode = env.REWRITE_LLM?.toLowerCase();
  if (mode === "off") return undefined;
  if (mode !== "claude" && !env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) return undefined;
  return claudeRewriter({ model: env.REWRITE_MODEL || DEFAULT_REWRITE_MODEL });
}

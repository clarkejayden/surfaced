import grid from "../../prompts/prompts.json" with { type: "json" };
import type { Prompt } from "./types.js";

/** Imported, not read from disk, so it survives bundling (Netlify Server's code is read-only and bundled). */
export async function loadPrompts(): Promise<Prompt[]> {
  return (grid as unknown as { prompts: Prompt[] }).prompts;
}

export const byFastMode = (p: Prompt) => p.fast_mode;
export const bySplit = (split: Prompt["split"]) => (p: Prompt) => p.split === split;

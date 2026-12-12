import { readFile } from "node:fs/promises";
import type { Prompt } from "./types.js";

const PROMPTS_PATH = new URL("../../prompts/prompts.json", import.meta.url);

export async function loadPrompts(): Promise<Prompt[]> {
  const data = JSON.parse(await readFile(PROMPTS_PATH, "utf8")) as { prompts: Prompt[] };
  return data.prompts;
}

export const byFastMode = (p: Prompt) => p.fast_mode;
export const bySplit = (split: Prompt["split"]) => (p: Prompt) => p.split === split;

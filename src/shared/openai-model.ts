export const DEFAULT_OPENAI_MODEL = "gpt-6.1-terra";

export function openAIModel(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

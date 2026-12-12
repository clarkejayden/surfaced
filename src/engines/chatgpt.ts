/**
 * ChatGPT with web search. Not built yet: decided 2026-12-12 to test String's
 * /v1/integrations/chatgpt/answer endpoint first (it is not in String's public
 * spec; check whether it takes a location) and fall back to the OpenAI API's
 * web search with the searcher's location set.
 */
export interface ChatGptAnswer {
  text: string;
  cited_urls: string[];
  raw: unknown;
}

export async function askChatGpt(_query: string, _location: string): Promise<ChatGptAnswer> {
  throw new Error("askChatGpt: not implemented yet (see file header)");
}

/**
 * The audit: ask every prompt on every engine `runs` times, then parse each
 * answer into the shared AnswerRecord. Parsing happens after all answers are
 * in, so a business one engine names late still counts in earlier answers.
 */
import { askEngine, type AreaSpec, type EngineAnswer } from "../engines/index.js";
import type { AnswerRecord, EngineId, Prompt } from "../shared/types.js";
import { mapPool } from "../util/async.js";
import { extractCandidateNames, makeBusiness, type Roster } from "./roster.js";

export type AuditAnswer =
  | ({ ok: true; prompt_id: string } & EngineAnswer)
  | { ok: false; prompt_id: string; engine: EngineId; query: string; run: number; error: string };

export interface AuditOptions {
  prompts: Prompt[];
  engines: EngineId[];
  runs: number;
  area: AreaSpec;
  concurrency?: number;
  chatGptAttempts?: number;
  onAnswer?: (a: AuditAnswer, done: number, total: number) => void;
  /** Set for a re-check: ask the engines again instead of replaying cached answers. */
  asOf?: string;
}

export async function collectAnswers(opts: AuditOptions): Promise<AuditAnswer[]> {
  const jobs: Array<{ prompt: Prompt; engine: EngineId; run: number }> = [];
  for (let run = 0; run < opts.runs; run++) {
    for (const prompt of opts.prompts) for (const engine of opts.engines) jobs.push({ prompt, engine, run });
  }
  let done = 0;
  return mapPool(jobs, opts.concurrency ?? 8, async ({ prompt, engine, run }) => {
    let answer: AuditAnswer;
    try {
      answer = { ok: true, prompt_id: prompt.id, ...(await askEngine(engine, prompt.text, opts.area, run, { chatGptAttempts: opts.chatGptAttempts, asOf: opts.asOf })) };
    } catch (err) {
      answer = {
        ok: false,
        prompt_id: prompt.id,
        engine,
        query: prompt.text,
        run,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    opts.onAnswer?.(answer, ++done, jobs.length);
    return answer;
  });
}

/** Add every business the answers list (AI Mode place cards, bold list items) to the roster. */
export function discoverBusinesses(answers: AuditAnswer[], roster: Roster): void {
  for (const a of answers) {
    if (!a.ok) continue;
    for (const p of a.places) roster.add(makeBusiness(p.name, { website: p.url }));
    // AI Mode lists its places as cards; its headings are section labels
    // ("Casual & Pubs"), so read names from the text only when there are no cards.
    if (a.places.length) continue;
    for (const name of extractCandidateNames(a.text)) roster.add(makeBusiness(name));
  }
}

/**
 * Who an answer names, in order. AI Mode sometimes shows a place only as a
 * card (its name isn't in the text), so cards the text missed are added after.
 */
export function mentionsWithPlaces(a: Extract<AuditAnswer, { ok: true }>, roster: Roster): string[] {
  const ids = roster.mentions(a.text);
  for (const p of a.places) {
    const id = roster.mentions(p.name)[0];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function toRecord(a: AuditAnswer, roster: Roster): AnswerRecord {
  const base = { prompt: a.prompt_id, engine: a.engine, run: a.run, source: "real" as const };
  if (!a.ok) {
    return {
      ...base,
      businesses_mentioned_in_order: [],
      cited_urls: [],
      raw_text: "",
      status: "error",
      created_at: new Date().toISOString(),
      error: a.error,
    };
  }
  return {
    ...base,
    businesses_mentioned_in_order: mentionsWithPlaces(a, roster),
    cited_urls: a.citations.map((c) => c.url),
    raw_text: a.text,
    status: a.text.trim() ? "ok" : "no_answer",
    created_at: a.fetched_at,
  };
}

export function parseAnswers(answers: AuditAnswer[], roster: Roster): AnswerRecord[] {
  discoverBusinesses(answers, roster);
  return answers.map((a) => toRecord(a, roster));
}

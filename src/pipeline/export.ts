/**
 * Save an audit in the shared format, for 2a (simulator) to compare against:
 *   prompts.json    the prompts asked, with tuning/holdout labels
 *   real.json       one AnswerRecord per answer, errors and no-answers included
 *   businesses.json target first, then competitors, with ids, aliases, domains
 *   raw.json        what each engine returned, as returned: answer text,
 *                   citations, and AI Mode place cards kept separate, plus the
 *                   location, run number and time of each call
 * Written to cache/exports/<business id>/ (or the cache fallback folder).
 */
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AreaSpec } from "../engines/index.js";
import type { AnswerRecord, Prompt } from "../shared/types.js";
import type { AuditAnswer } from "./audit.js";
import type { Roster } from "./roster.js";

export interface AuditInput {
  roster: Roster;
  prompts: Prompt[];
  records: AnswerRecord[];
  answers: AuditAnswer[];
  area: AreaSpec & { label: string };
}

export type AuditFiles = Record<"prompts.json" | "real.json" | "businesses.json" | "raw.json", unknown>;

/** The four export files, in memory: written to disk below, or saved as a batch (audit-store.ts). */
export function auditFiles(input: AuditInput): AuditFiles {
  const { roster, prompts, records, answers, area } = input;
  const target = roster.target;
  const businesses = [target, ...roster.all().filter((b) => b.id !== target.id)];
  const raw = answers.map((a) => ({
    target_id: target.id,
    target_name: target.name,
    area: area.label,
    location: area.location,
    coordinates: area.coordinates,
    prompt_id: a.prompt_id,
    engine: a.engine,
    query: a.query,
    run: a.run,
    ...(a.ok
      ? { status: a.text.trim() ? "ok" : "no_answer", fetched_at: a.fetched_at, answer_text: a.text, citations: a.citations, place_cards: a.places }
      : { status: "error", error: a.error }),
  }));
  return {
    "prompts.json": prompts,
    "real.json": records,
    "businesses.json": businesses,
    "raw.json": raw,
  };
}

export async function exportAudit(input: AuditInput, files: AuditFiles = auditFiles(input)): Promise<string | undefined> {
  const target = input.roster.target;
  const dirs = [
    path.join(process.env.CACHE_DIR ?? path.resolve("cache"), "exports", target.id),
    path.join(os.tmpdir(), "surfaced-cache", "exports", target.id),
  ];
  for (const dir of dirs) {
    try {
      await mkdir(dir, { recursive: true });
      for (const [name, value] of Object.entries(files)) await writeFile(path.join(dir, name), JSON.stringify(value, null, 2));
      return dir;
    } catch {
      // read-only (e.g. on Netlify): try the next folder
    }
  }
  return undefined;
}

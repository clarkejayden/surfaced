/**
 * Turn a one-run live batch into a same-day repeat: the batch's answers as run 0,
 * plus more Google AI Mode runs of the same questions from the same spot, today.
 *
 *   NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/repeat-runs.ts <batch-dir> <out-dir> [runs=3]
 *
 * A live check asks each question once, too little to measure how much real AI
 * changes on its own. The batch's own answers are seeded into the answer cache as
 * run 0, so only runs 1..runs-1 are new calls. Writes <out-dir>/prompts.json,
 * businesses.json and raw.json, an export real-variance.ts can analyse, and whose
 * `collect` adds a later day.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheGet, cachePut } from "../cache/cache.js";
import { answerCacheKey, type AreaSpec, type EngineAnswer } from "../engines/index.js";
import { collectAnswers } from "../pipeline/audit.js";
import type { Prompt } from "../shared/types.js";
import { toAuditAnswer, type RawAnswer } from "./real-variance.js";

type BatchRow = RawAnswer & { target_id: string; area: string; location: string; coordinates: AreaSpec["coordinates"] };

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** The batch's answers as cache entries, keyed the way askEngine looks them up (no asOf). */
export function seedEntries(rows: BatchRow[]): Array<{ key: unknown; value: EngineAnswer }> {
  return rows.flatMap((r) => {
    const a = toAuditAnswer(r);
    if (!a.ok || !a.text.trim()) return [];
    const area = { location: r.location, coordinates: r.coordinates };
    const value: EngineAnswer = { engine: a.engine, query: a.query, run: a.run, text: a.text, citations: a.citations, places: a.places, fetched_at: a.fetched_at };
    return [{ key: answerCacheKey(a.engine, a.query, area, a.run), value }];
  });
}

async function main() {
  const [batch, out, n] = process.argv.slice(2);
  const runs = Number(n ?? 3);
  if (!batch || !out || !(runs >= 2)) throw new Error("Usage: repeat-runs.ts <batch-dir> <out-dir> [runs>=2]");
  const [prompts, rows] = await Promise.all([read<Prompt[]>(path.join(batch, "prompts.json")), read<BatchRow[]>(path.join(batch, "raw.json"))]);
  const first = rows[0]!;
  if (rows.some((r) => r.engine !== "google_ai_mode" || r.run !== 0)) throw new Error("expected one Google AI Mode run");
  let seeded = 0;
  for (const { key, value } of seedEntries(rows)) {
    if (!(await cacheGet("real", key))) (await cachePut("real", key, value), seeded++);
  }
  console.log(`seeded ${seeded} batch answers as run 0; asking ${(runs - 1) * prompts.length} more`);
  const area: AreaSpec = { location: first.location, coordinates: first.coordinates };
  const answers = await collectAnswers({
    prompts, engines: ["google_ai_mode"], runs, area, concurrency: 4,
    onAnswer: (a, done, total) => {
      if (!a.ok) console.warn(`  error ${a.prompt_id} run ${a.run}: ${a.error}`);
      if (done % 10 === 0 || done === total) console.log(`  ${done}/${total}`);
    },
  });
  const raw = answers.map((a) => ({
    target_id: first.target_id, area: first.area, location: area.location, coordinates: area.coordinates,
    prompt_id: a.prompt_id, engine: a.engine, query: a.query, run: a.run,
    ...(a.ok
      ? { status: a.text.trim() ? "ok" : "no_answer", fetched_at: a.fetched_at, answer_text: a.text, citations: a.citations, place_cards: a.places }
      : { status: "error", error: a.error }),
  }));
  await mkdir(out, { recursive: true });
  await Promise.all(["prompts.json", "businesses.json"].map((f) => copyFile(path.join(batch, f), path.join(out, f))));
  await writeFile(path.join(out, "raw.json"), JSON.stringify(raw, null, 2));
  console.log(`wrote ${raw.length} answers, ${raw.filter((r) => r.status !== "ok").length} not ok`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

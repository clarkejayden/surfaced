/**
 * Check an unedited simulator baseline against real answers, for any business.
 *
 *   OPENAI_API_KEY=... npx tsx src/eval/sim-vs-real.ts <export-dir> <frozen.json> [engine]
 *   SIMULATOR_PROMPT=broad ...                     # the broad prompt (generate.ts)
 *
 * <export-dir> is an audit export (prompts.json, businesses.json, real.json; the
 * target is the first business). <frozen.json> is an ordinary-search snapshot set
 * from prepare-organic. Simulates every question, 3 source orders, seed 19, then
 * prints how often the simulator declines, how often it names the target, and the
 * question-by-question name comparison (nameAgreement) against the real answers.
 */
import { readFile } from "node:fs/promises";
import { nameAgreement } from "../simulator/calibrate.js";
import { modelGenerator } from "../simulator/generate.js";
import { createSimulator } from "../simulator/simulate.js";
import type { AnswerRecord, Business, EngineId, Prompt, SnapshotSet } from "../shared/types.js";
import { throttled } from "./quad-lift.js";

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

export function summarize(real: AnswerRecord[], simulated: AnswerRecord[], targetId: string) {
  const status = (rows: AnswerRecord[]) =>
    rows.reduce<Record<string, number>>((s, r) => ((s[r.status] = (s[r.status] ?? 0) + 1), s), {});
  const named = (rows: AnswerRecord[]) => rows.filter((r) => r.status === "ok" && r.businesses_mentioned_in_order.includes(targetId)).length;
  return {
    real: { answers: real.length, status: status(real), target_named: named(real) },
    simulated: { answers: simulated.length, status: status(simulated), target_named: named(simulated) },
    names: nameAgreement(real, simulated),
  };
}

async function main() {
  const [dir, frozenFile, engineArg] = process.argv.slice(2);
  if (!dir || !frozenFile) throw new Error("Usage: sim-vs-real.ts <export-dir> <frozen.json> [engine]");
  const engine = (engineArg ?? "chatgpt") as EngineId;
  const [prompts, businesses, realAll, frozen] = await Promise.all([
    read<Prompt[]>(`${dir}/prompts.json`),
    read<Business[]>(`${dir}/businesses.json`),
    read<AnswerRecord[]>(`${dir}/real.json`),
    read<{ set?: SnapshotSet } & SnapshotSet>(frozenFile),
  ]);
  const set: SnapshotSet = frozen.set ?? frozen;
  let calls = 0;
  const simulate = createSimulator({
    businesses,
    generators: { [engine]: throttled(modelGenerator(engine), 8, 3, () => {
      if (++calls % 50 === 0) console.error(`${calls} generation calls`);
    }) },
  });
  const simulated = await simulate(prompts, set, { engine, orders: 3, seed: 19 });
  const real = realAll.filter((r) => r.engine === engine);
  console.log(JSON.stringify({ engine, prompt: process.env.SIMULATOR_PROMPT?.trim() || "default", calls, ...summarize(real, simulated, businesses[0]!.id) }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

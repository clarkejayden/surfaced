/** Re-render the final provider response for each slot, including rejected generations.
 * The transport reads only the local wire archive and checks the outgoing body byte for byte.
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modelGenerator } from "../../src/simulator/generate.js";
import { createSimulator } from "../../src/simulator/simulate.js";
import type { AnswerRecord, Business, EngineId, Prompt, SnapshotSet } from "../../src/shared/types.js";

const work = "cache/raw/organic-quad";
const read = <T>(p:string):T => JSON.parse(readFileSync(p,"utf8"));
const prompts = read<Prompt[]>("cache/exports/quad/prompts.json");
const businesses = read<Business[]>("cache/exports/quad/businesses.json");
const set = read<SnapshotSet>(work+"/frozen.json");
const path = new AsyncLocalStorage<string>();
let count = 0;
globalThis.fetch = async (_url, init) => {
  const prefix = path.getStore();
  assert(prefix);
  const attempt = [3,2,1].find(a=>existsSync(prefix+"-"+a+".response"));
  assert(attempt, "Missing private provider response");
  assert.equal(init?.body,readFileSync(prefix+"-"+attempt+".request","utf8"));
  count++;
  return new Response(readFileSync(prefix+"-"+attempt+".response","utf8"), { status: 200 });
};
// The adapters require nonempty placeholders even with an offline transport.
process.env.OPENAI_API_KEY = process.env.ANTHROPIC_API_KEY = "offline";
process.env.CACHE_ONLY = "0";
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
process.env.SIMULATOR_GPT_MODEL = "gpt-6.1-terra";
const cacheDir = mkdtempSync(join(tmpdir(),"quad-wire-replay-"));
for (const engine of ["google_ai_mode","chatgpt"] as EngineId[]) {
  const generator = modelGenerator(engine);
  const run = createSimulator({ businesses, cacheDir, generators: {
    [engine]: { id: generator.id, generate: req => path.run(join(work,engine,String(req.seed)), () => generator.generate(req)) },
  } });
  const actual = await run(prompts,set,{engine,orders:3,seed:19});
  const expected = read<AnswerRecord[]>(join(work,engine+".rows.json"));
  const withoutTime = ({created_at, ...rest}: AnswerRecord) => rest;
  assert.deepEqual(actual.map(withoutTime),expected.map(withoutTime));
}
assert.equal(count,300);
console.log("300 exact private provider requests and rendered outcomes verified offline");

/** Study instrumentation around the production simulator and the same model factories as PR #54.
 * Store wire bodies privately, never request headers. Restart a slot only with an identical input.
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { modelGenerator, type GeneratorRequest } from "../../src/simulator/generate.js";
import { createSimulator } from "../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../src/shared/types.js";

const engine = process.argv[2];
assert(engine === "google_ai_mode" || engine === "chatgpt");
const work = "cache/raw/organic-quad";
const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8"));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const write = (p: string, value: unknown) => writeFileSync(p, JSON.stringify(value), { mode: 0o600 });
const prompts = read<Prompt[]>("cache/exports/quad/prompts.json");
const businesses = read<Business[]>("cache/exports/quad/businesses.json");
const frozen = read<SnapshotSet>(join(work, "frozen.json"));
assert(frozen.organic?.orders === 3 && prompts.length === 50);
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
process.env.SIMULATOR_GPT_MODEL = "gpt-6.1-terra";
const generator = modelGenerator(engine);
const directory = join(work, engine);
mkdirSync(directory, { recursive: true, mode: 0o700 });
const state = new AsyncLocalStorage<{ slot: string; attempt: number; http?: number }>();
const network = globalThis.fetch;
let stop = "";
let tokens = 0;
globalThis.fetch = async (url, options) => {
  const active = state.getStore();
  assert(active && typeof options?.body === "string" && !stop && process.env.CACHE_ONLY !== "1");
  const path = join(directory, active.slot + "-" + active.attempt);
  const request = options.body;
  writeFileSync(path + ".request", request, { mode: 0o600 });
  const response = await network(url, options);
  active.http = response.status;
  const body = await response.clone().text();
  writeFileSync(path + ".response", body, { mode: 0o600 });
  const data = JSON.parse(body || "null");
  if (response.ok) tokens += (data?.usage?.input_tokens ?? 0) + (data?.usage?.cache_read_input_tokens ?? 0) +
    (data?.usage?.cache_creation_input_tokens ?? 0);
  else if ([401, 402, 403].includes(response.status) || /insufficient.quota|credit balance|billing/i.test(body)) {
    stop = `Provider blocked (HTTP ${response.status})`;
  }
  if (tokens > (engine === "chatgpt" ? 620_000 : 1_300_000)) stop = "Lane input token cap reached";
  return response;
};
const seed = 19;
const generate = async (request: GeneratorRequest) => {
  const slot = String(request.seed);
  for (let attempt = 1; ; attempt++) {
    if (stop) throw new Error(stop);
    const active: NonNullable<ReturnType<typeof state.getStore>> = { slot, attempt };
    try {
      return await state.run(active, () => generator.generate(request));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Generation failed";
      if (/Missing .*API_KEY/.test(message)) stop = message;
      const transient = active.http === undefined ? /timed out|request failed/.test(message) :
        [408, 409, 429].includes(active.http) || active.http >= 500;
      if (stop || attempt === 3 || !transient) throw error;
      await delay(1200 * 2 ** (attempt - 1));
    }
  }
};
const run = createSimulator({ businesses, generators: { [engine]: { id: generator.id, generate } },
  cacheDir: join(work, "generated") });
const completed: AnswerRecord[] = [];
for (const prompt of prompts) {
  const identity = sha(JSON.stringify([generator.id, seed, prompt, frozen.organic.slots[prompt.id], businesses,
    frozen.organic.slots[prompt.id]!.map(slot => frozen.context[slot.observation]!.map(id => frozen.snapshots[id]))]));
  const path = join(directory, identity + ".rows.json");
  if (existsSync(path)) {
    completed.push(...read<AnswerRecord[]>(path));
    continue;
  }
  const rows = await run([prompt], frozen, { engine, orders: 3, seed });
  write(path, rows);
  completed.push(...rows);
  console.log(engine, completed.length, "slots", stop);
}
write(join(work, engine + ".rows.json"), completed);

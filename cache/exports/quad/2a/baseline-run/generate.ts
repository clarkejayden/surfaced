import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROFILES } from "../../../../../src/pipeline/profiles.js";
import { modelGenerator, type GeneratorRequest } from "../../../../../src/simulator/generate.js";
import { createSimulator } from "../../../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, SnapshotSet } from "../../../../../src/shared/types.js";

const [engine, inputArg, workArg, mode] = process.argv.slice(2);
assert(engine === "google_ai_mode" || engine === "chatgpt");
assert(inputArg && workArg);
assert(mode === "live" || mode === "offline" || mode === "sample");
const input = resolve(inputArg);
const work = resolve(workArg);
const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8"));
const businesses = read<Business[]>("cache/exports/quad/businesses.json");
const exported = read<typeof PROFILES.quad.prompts>("cache/exports/quad/prompts.json");
const prompts = PROFILES.quad.prompts;
assert.deepEqual(exported, prompts);
const frozenFile = resolve(input, `frozen-${engine}.json`);
const frozen = read<SnapshotSet>(frozenFile);
assert.equal(Object.keys(frozen.context).length, prompts.length);
for (const { id } of prompts) {
  const sources = frozen.context[id];
  assert(sources?.includes("quad-home") && new Set(sources).size === sources.length);
}
assert.equal(frozen.snapshots["quad-home"]?.url, "https://joinquad.ai");
const seed = 19;
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
process.env.SIMULATOR_GPT_MODEL = "gpt-6.1-terra";
process.env.CACHE_ONLY = mode === "live" ? "0" : "1";
const generator = modelGenerator(engine);
const save = (kind: string, info: unknown) =>
  appendFileSync(resolve(work, `${engine}.${mode}.${kind}.jsonl`), JSON.stringify(info) + "\n", { mode: 0o600 });
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
save("events", { type: "input", frozen_sha256: digest(readFileSync(frozenFile)), seed, generator_sha256: digest(generator.id) });

type Attempt = { http?: number; code?: string; reported_model?: string; usage?: Record<string, number> };
const requestState = new AsyncLocalStorage<Attempt>();
const networkFetch = globalThis.fetch;
const safe = (s: unknown) => typeof s === "string" && /^[a-zA-Z0-9_.-]{1,80}$/.test(s) ? s : undefined;
let inputTokens = 0;
let outputTokens = 0;
let blocked: string | undefined;
globalThis.fetch = async (url, options) => {
  const state = requestState.getStore();
  assert(mode === "live" && state, "Provider network disabled for replay");
  const response = await networkFetch(url, options);
  state.http = response.status;
  if (!response.ok) {
    const payload = await response.clone().json().catch(() => null);
    state.code = safe(payload?.error?.code) ?? safe(payload?.error?.type);
    const msg = typeof payload?.error?.message === "string" ? payload.error.message : "";
    if (/credit balance is too low|billing|insufficient.quota/i.test(msg)) state.code = "billing_or_quota";
    if (response.status < 500 && ![408, 409, 429].includes(response.status) || /billing|quota/.test(state.code ?? "")) {
      blocked = `Provider HTTP ${response.status}${state.code ? ` (${state.code})` : ""}`;
    }
    return response;
  }
  const json = response.json.bind(response);
  response.json = async () => {
    const value = await json();
    state.reported_model = safe(value?.model);
    const usage = value?.usage;
    if (usage) {
      state.usage = {};
      for (const key of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "total_tokens"]) {
        if (Number.isSafeInteger(usage[key])) state.usage[key] = usage[key];
      }
      if (Number.isSafeInteger(usage.output_tokens_details?.reasoning_tokens)) {
        state.usage.reasoning_tokens = usage.output_tokens_details.reasoning_tokens;
      }
      if (Number.isSafeInteger(usage.input_tokens_details?.cached_tokens)) {
        state.usage.cached_tokens = usage.input_tokens_details.cached_tokens;
      }
      inputTokens += (state.usage.input_tokens ?? 0) + (state.usage.cache_read_input_tokens ?? 0) + (state.usage.cache_creation_input_tokens ?? 0);
      outputTokens += state.usage.output_tokens ?? 0;
      if (inputTokens > 1_500_000 || outputTokens > 600_000) blocked = "Run token budget reached";
    }
    return value;
  };
  return response;
};

const simulate = createSimulator({
  businesses,
  cacheDir: resolve(work, "generated"),
  generators: { [engine]: {
    id: generator.id,
    async generate(request: GeneratorRequest) {
      for (let attempt = 1; ; attempt++) {
        if (blocked) throw new Error(blocked);
        const state: Attempt = {};
        try {
          const result = await requestState.run(state, () => generator.generate(request));
          save("events", { type: "attempt", order_seed: request.seed, attempt, ...state, adapter_completed: true });
          return result;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown generation error";
          save("events", { type: "attempt", order_seed: request.seed, attempt, ...state, adapter_completed: false, error: message });
          const transient = state.http === undefined ? /timed out|request failed/.test(message) :
            [408, 409, 429].includes(state.http) || state.http >= 500;
          if (blocked) throw new Error(blocked);
          if (!transient || attempt === 3) throw error;
          await delay(1000 * 2 ** (attempt - 1) + Math.random() * 600);
        }
      }
    },
  } },
});

const run = async (batch: typeof prompts, orders: number) => simulate(batch, frozen, { engine, orders, seed });
function checkpoint(rows: AnswerRecord[]) {
  for (const row of rows) save("rows", row);
}
if (mode === "sample") {
  const rows = await run([prompts[0]!], 3);
  assert(rows.every((row) => row.status !== "error"), "Expected three real generation cache entries");
  checkpoint(rows);
} else if (mode === "offline") {
  checkpoint(await run(prompts, 3));
} else {
  const probe = (await run([prompts[0]!], 1))[0]!;
  checkpoint([probe]);
  console.log(engine, "probe", probe.status, probe.error ?? "");
  if (probe.status === "error" && /Missing .*API_KEY/.test(probe.error ?? "")) blocked = probe.error;
  if (probe.status === "error" && /HTTP|timed out|request failed/.test(probe.error ?? "")) blocked ??= probe.error;
  for (let i = 0; !blocked && i < prompts.length; i += 2) {
    const rows = await run(prompts.slice(i, i + 2), 3);
    checkpoint(rows.filter((row) => i || row.run || row.prompt !== prompts[0]!.id || probe.status === "error"));
    console.log(engine, Math.min(i + 2, prompts.length), "prompts attempted", Object.fromEntries(
      ["ok", "no_answer", "error"].map((status) => [status, rows.filter((row) => row.status === status).length])));
    if (rows.every((row) => row.status === "error" && /HTTP|timed out|request failed/.test(row.error ?? ""))) {
      blocked ??= rows[0]?.error;
    }
  }
  save("events", { type: "finish", blocked: blocked ?? null });
  if (blocked) console.log(engine, "stopped", blocked);
}

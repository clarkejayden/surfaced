import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { setTimeout as pace } from "node:timers/promises";
import { modelGenerator, type GeneratorRequest } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../../src/shared/types.js";
import { json, optional, prompts, raw, read, seal, sha, stamp } from "./evidence.js";

const mode = process.argv[2];
assert(mode === "collect" || mode === "replay");
const live = mode === "collect";
const businesses = await read<Business[]>(raw+"/businesses.json");
assert.equal(businesses.length, 148);
const sealData = await read<{sha256: string; frozen_at: string}>(raw+"/evidence-seal.json");
const frozenFile = await readFile(raw+"/frozen.json");
assert.equal(sha(frozenFile), sealData.sha256);
const set = JSON.parse(frozenFile.toString()) as SnapshotSet;

if (live) {
  assert(process.env.ANTHROPIC_API_KEY?.trim(), "Surfaced project Anthropic key is unavailable");
  assert(!process.env.ANTHROPIC_BASE_URL?.trim(), "An Anthropic endpoint override is present");
  await mkdir(raw+"/haiku", {recursive: true, mode: 0o700});
  await mkdir(raw+"/haiku-provider", {recursive: true, mode: 0o700});
  await seal(raw+"/haiku-started.json", {started_at: stamp(), evidence_sha256: sealData.sha256});
}
process.env.CACHE_ONLY = live ? "0" : "1";
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
const engine = "google_ai_mode";
const options = { engine, orders: 3, seed: 19 } as const;
const generator = modelGenerator(engine);
const [generatorType, model, version] = JSON.parse(generator.id);
assert.equal(generatorType, "passage-citations-anthropic-v1");
assert.equal(model, "claude-haiku-5-5");
assert.equal(version, "2026-10-21");

type Attempt = {
  prompt: string; run: number; attempt: number; request_sha256: string; started_at: string;
  captured_at?: string; http_status?: number; request_id?: string | null; disposition?: string;
  reported_model?: string; stop_reason?: string; response_sha256?: string;
  usage?: Record<string, number>;
};
const attempts = new AsyncLocalStorage<Attempt>();
const provider = globalThis.fetch;
let stopped: string | undefined;
let requests = 0;
let retries = 0;
globalThis.fetch = async (input, init) => {
  assert(live && input === "https://api.anthropic.com/v1/messages");
  const attempt = attempts.getStore();
  assert(attempt, "Missing Anthropic slot identity");
  if (stopped) throw Error("Stopped Anthropic provider");
  const body = JSON.parse(init?.body as string);
  assert.equal(body.model, model);
  assert(!body.tools && !body.tool_choice);
  requests++;
  await appendFile(raw+"/haiku-attempts.jsonl", JSON.stringify({phase:"sent", ...attempt})+"\n", {mode:0o600});
  let response: Response;
  try {
    response = await provider(input, init);
  } catch (error) {
    attempt.disposition = "transport_error";
    attempt.captured_at = stamp();
    throw error;
  }
  attempt.http_status = response.status;
  attempt.request_id = response.headers.get("request-id");
  attempt.captured_at = stamp();
  const reply = await response.clone().json().catch(() => null);
  if (typeof reply?.model === "string" && /^claude-[a-z0-9.-]+$/.test(reply.model)) attempt.reported_model = reply.model;
  if (typeof reply?.stop_reason === "string" && /^[a-z_]+$/.test(reply.stop_reason)) attempt.stop_reason = reply.stop_reason;
  if (reply?.usage) {
    attempt.usage = Object.fromEntries(Object.entries(reply.usage)
      .filter((entry): entry is [string, number] => Number.isFinite(entry[1])));
  }
  if (response.ok && reply) {
    const privateResponse = {model: reply.model, stop_reason: reply.stop_reason,
      content: reply.content, usage: reply.usage, captured_at: attempt.captured_at};
    await seal(raw+"/haiku-provider/"+attempt.prompt+"-"+attempt.run+"-"+attempt.attempt+".json", privateResponse);
    attempt.response_sha256 = sha(json(privateResponse));
  }
  if (response.status === 402 ||
      /credit balance is too low|insufficient (?:credits|balance)|billing hard limit|quota.{0,20}exhaust/i.test(reply?.error?.message ?? "")) {
    stopped = "quota_exhausted";
  } else if ([401,403,404].includes(response.status)) stopped = "authorization_or_model_unavailable";
  return response;
};

const ids = new Map(prompts.map(p => [p.text,p.id]));
const wrapped = {
  id: generator.id,
  async generate(request: GeneratorRequest) {
    const prompt = ids.get(request.prompt);
    assert(prompt);
    for (let number = 1; ; number++) {
      if (stopped) throw Error("Anthropic stopped before attempt");
      const attempt: Attempt = {prompt, run:request.run, attempt:number,
        request_sha256:sha(JSON.stringify([generator.id,prompt,request])), started_at:stamp()};
      try {
        const result = await attempts.run(attempt, () => generator.generate(request));
        attempt.disposition = "returned";
        return result;
      } catch (error) {
        attempt.disposition ??= stopped ?? (attempt.http_status ? "http_or_output_error" : "transport_error");
        const retryable = attempt.disposition === "transport_error" ||
          [408,429,500,502,503,504,529].includes(attempt.http_status ?? 0);
        if (!retryable || stopped || number >= 2 || retries >= 10) throw error;
        retries++;
      } finally {
        attempt.captured_at ??= stamp();
        await appendFile(raw+"/haiku-attempts.jsonl", JSON.stringify({phase:"finished", ...attempt})+"\n", {mode:0o600});
      }
      await pace(2400+(retries%4)*750);
    }
  },
};

const simulator = createSimulator({businesses, cacheDir:raw+"/haiku-generator", generators:{[engine]:wrapped}});
async function run(prompt: typeof prompts[number]) {
  const path = raw+"/haiku/"+prompt.id+".json";
  const prior = await optional<AnswerRecord[]>(path);
  if (!live && !prior) return;
  assert(!live || !prior);
  const rows = await simulator([prompt as Prompt], set, options);
  if (live) {
    await seal(path, rows);
    console.log(prompt.id, rows.map(row => row.status).join(" "));
  } else {
    for (const [i, actual] of rows.entries()) {
      const expected = prior![i]!;
      if (expected.status === "error") assert.equal(actual.error, "Simulator cache miss in CACHE_ONLY mode");
      else assert.deepEqual({...actual, created_at: expected.created_at}, expected);
    }
  }
}
for (let i=0; i<prompts.length && !stopped; i++) {
  await run(prompts[i]!);
  if (live) await pace(300);
}
if (live) {
  await seal(raw+"/haiku-collection.json", {finished:stamp(), requests, retries, stop:stopped??null,
    model, anthropic_version:version, generator_sha256:sha(generator.id), evidence_sha256:sealData.sha256,
    options});
}
console.log(mode, "complete. Claude requests made:", requests);

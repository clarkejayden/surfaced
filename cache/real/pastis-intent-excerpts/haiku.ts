import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { modelGenerator, type GeneratorRequest } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, SnapshotSet } from "../../../src/shared/types.js";
import { archivedInputs, checked, modelHash, options, output, prompts, read, seal, sha, stamp } from "./inputs.js";

const mode = process.argv[2];
assert(mode === "collect" || mode === "replay");
const live = mode === "collect";
const { archive, manifest, baseline } = await archivedInputs();
const receipt = await read<{ prepared_at: string; candidate_sha256: string; changed_prompts: number }>(
  output + "/source-manifest.json");
const candidate = await checked<SnapshotSet>(output + "/candidate.json", receipt.candidate_sha256);
const businesses = await checked<Business[]>(archive + "/businesses.json", manifest.registry_sha256);
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
process.env.CACHE_ONLY = live ? "0" : "1";
const generator = modelGenerator(options.engine);
assert.equal(sha(generator.id), modelHash);
const [, model, version, system, settings] = JSON.parse(generator.id);

type Attempt = { prompt: string; run: number; attempt: number; started_at: string;
  request_sha256?: string; status?: number; request_id?: string | null; message_id?: string;
  response_sha256?: string; model?: string; disposition?: string };
const slot = new AsyncLocalStorage<Attempt>();
const realFetch = globalThis.fetch;
let requests = 0;
let retries = 0;
let stopped: string | undefined;
let invariantFailed = false;
let finished = 0;

if (live) {
  assert(receipt.changed_prompts > 0);
  assert(process.env.ANTHROPIC_API_KEY?.trim(), "Project credential unavailable");
  assert(!process.env.ANTHROPIC_BASE_URL?.trim(), "Anthropic endpoint override");
  await seal(output + "/started.json", { started_at: stamp(), source_manifest_sha256:
    sha(await readFile(output + "/source-manifest.json")), options, generator_sha256: modelHash });
  await mkdir(output + "/responses", { mode: 0o700 });
  await mkdir(output + "/answers", { mode: 0o700 });
}

globalThis.fetch = async (input, init) => {
  assert(live, "Replay attempted network access");
  const attempt = slot.getStore()!;
  if (stopped) throw Error("Anthropic stopped before attempt");
  try {
    assert(input === "https://api.anthropic.com/v1/messages" && attempt && requests < 100);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("anthropic-version"), version);
    assert(!headers.has("anthropic-beta"));
    const body = JSON.parse(init?.body as string);
    // Pin the archived wire defaults by requiring the same exact request fields.
    assert.deepEqual(body, { model, system, messages: body.messages, ...settings });
    assert.equal(body.messages.length, 1);
    assert.equal(body.messages[0].role, "user");
    attempt.request_sha256 = sha(init?.body as string);
  } catch {
    invariantFailed = true;
    stopped = "request_invariant";
    throw Error("Unexpected Anthropic request settings");
  }
  requests++;
  await appendFile(output + "/attempts.jsonl", JSON.stringify({ phase: "sent", ...attempt }) + "\n", { mode: 0o600 });
  const response = await realFetch(input, init);
  attempt.status = response.status;
  attempt.request_id = response.headers.get("request-id");
  const bytes = Buffer.from(await response.clone().arrayBuffer());
  let reply;
  try { reply = JSON.parse(bytes.toString()); } catch { reply = null; }
  reply ??= {};
  attempt.message_id = typeof reply.id === "string" ? reply.id : undefined;
  attempt.model = typeof reply.model === "string" ? reply.model : undefined;
  attempt.response_sha256 = sha(bytes);
  await seal(output + "/responses/" + attempt.prompt + "-" + attempt.run + "-" + attempt.attempt + ".json",
    { response_body: bytes.toString(), captured_at: stamp(), request_id: attempt.request_id, message_id: attempt.message_id });
  if (response.status === 402 ||
      /credit balance is too low|insufficient (?:credits|balance)|billing hard limit|quota.{0,20}exhaust/i.test(reply.error?.message ?? "")) {
    stopped = "quota_exhausted";
  } else if ([400, 401, 403, 404].includes(response.status)) stopped = "authorization_or_request_unavailable";
  return response;
};

const promptIds = new Map(prompts.map(p => [p.text, p.id]));
const wrapped = {
  id: generator.id,
  async generate(request: GeneratorRequest) {
    for (let number = 1; ; number++) {
      if (stopped) throw Error("Anthropic stopped before attempt");
      const attempt = { prompt: promptIds.get(request.prompt)!, run: request.run, attempt: number,
        started_at: stamp() } as Attempt;
      try {
        const result = await slot.run(attempt, () => generator.generate(request));
        attempt.disposition = "returned";
        return result;
      } catch (error) {
        attempt.disposition = stopped ?? (attempt.status ? "http_or_output_error" : "transport_error");
        const retryable = attempt.disposition === "transport_error" ||
          [408, 429, 500, 502, 503, 504, 529].includes(attempt.status ?? 0);
        if (!retryable || stopped || number >= 2 || retries >= 10) throw error;
        retries++;
      } finally {
        await appendFile(output + "/attempts.jsonl", JSON.stringify({ phase: "finished",
          ...attempt, finished_at: stamp() }) + "\n", { mode: 0o600 });
        finished++;
      }
      await delay(2500);
    }
  },
};

const arms = live ? [[candidate, output + "/generator", output + "/answers"]] as const : [
  [baseline, archive + "/haiku-generator", archive + "/haiku"],
  [candidate, output + "/generator", output + "/answers"],
] as const;
for (const [set, cacheDir, answerDir] of arms) {
  const simulator = createSimulator({ businesses, cacheDir, generators: {
    [options.engine]: live ? wrapped : { id: generator.id, async generate() { assert.fail("Replay cache miss"); } },
  } });
  let verified = 0;
  for (const p of prompts) {
    if (live && stopped) break;
    const path = answerDir + "/" + p.id + ".json";
    let archived: AnswerRecord[] | undefined;
    if (!live) {
      archived = await read<AnswerRecord[]>(path).catch(error => {
        if (error.code !== "ENOENT" || set === baseline) throw error;
        return undefined;
      });
      if (!archived) continue;
    }
    const rows = await simulator([p], set, options);
    if (live) {
      await seal(path, rows);
      if (p === prompts[0] || (prompts.indexOf(p) + 1) % 5 === 0)
        console.log("Candidate prompts recorded:", prompts.indexOf(p) + 1, "provider requests:", requests);
      await delay(300);
    } else {
      for (const [i, actual] of rows.entries()) {
        const expected = archived![i]!;
        if (expected.status === "error") assert.equal(actual.error, "Simulator cache miss in CACHE_ONLY mode");
        else {
          assert(isDeepStrictEqual({ ...actual, created_at: expected.created_at }, expected), "Archived simulator row differs");
          verified++;
        }
      }
    }
  }
  if (!live) console.log("Cached scorable or abstaining rows verified:", verified);
}
if (live) {
  assert(!invariantFailed && requests === finished && requests <= 90 + retries);
  await seal(output + "/collection.json", { finished_at: stamp(), requests, retries,
    stop: stopped ?? null, model, api_version: version, options, generator_sha256: modelHash,
    candidate_sha256: receipt.candidate_sha256 });
  console.log("Candidate collection complete:", requests, "requests,", retries, "retries,", stopped ?? "no provider stop");
}

import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { modelGenerator, type GeneratorRequest } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../../src/shared/types.js";
import { json, optional, prompts, raw, read, seal, sha, stamp } from "./evidence.js";

const mode = process.argv[2];
assert(mode === "collect" || mode === "replay");
const live = mode === "collect";
process.umask(0o077);
if (live) {
  assert(process.env.ANTHROPIC_API_KEY?.trim(), "Missing Surfaced project credential");
  assert(!process.env.ANTHROPIC_BASE_URL?.trim(), "Anthropic endpoint override present");
  await seal(raw+"/generation-started.json", {started_at:stamp()});
} else {
  process.env.ANTHROPIC_API_KEY = "offline-replay";
}
process.env.CACHE_ONLY = "0"; // Replay regenerates the outgoing body, but fetch is locally intercepted.
process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
const engine = "google_ai_mode";
const options = { engine, orders:3, seed:19 } as const;
const generator = modelGenerator(engine);
const [generatorType, model, version, , settings] = JSON.parse(generator.id);
assert.equal(generatorType,"passage-citations-anthropic-v1");
assert.equal(model,"claude-haiku-5-5");
assert.equal(version,"2026-10-21");

const businesses = await read<Business[]>(raw+"/businesses.json");
assert.equal(businesses.length,148);
const arms = ["baseline","candidate"] as const;
type Arm = typeof arms[number];
const sets = {} as Record<Arm,SnapshotSet>;
for (const [arm,name,sealName] of [
  ["baseline","frozen","evidence-seal"],["candidate","candidate","discovery-seal"],
] as const) {
  const bytes = await readFile(raw+"/"+name+".json");
  assert.equal(sha(bytes),(await read<{sha256:string}>(raw+"/"+sealName+".json")).sha256);
  sets[arm] = JSON.parse(bytes.toString());
}
const appended = new Set(Object.keys(sets.candidate.snapshots).filter(id=>!Object.hasOwn(sets.baseline.snapshots,id)));
const cache = live ? raw+"/generator" : await mkdtemp(raw+"/offline-generator-");
await mkdir(raw+"/anthropic",{recursive:true,mode:0o700});

type Job = {arm:Arm; prompt:string; run:number};
type Attempt = {
  started_at:string; captured_at:string; status:number|null; request_id:string|null;
  response_body_sha256:string|null; filename:string;
};
type Receipt = {
  job:Job; post_sha256:string; attempts:Attempt[]; reused_from?:string;
  disposition:"received" | "transport_error" | "provider_stopped";
};
type ResponseCapture = {status:number|null; body:string|null; request_id:string|null};
const idFor = (job:Job) => [job.prompt,job.run,job.arm].join("-");
const scope = new AsyncLocalStorage<Job>();
const provider = globalThis.fetch;
const posts = new Map<string,string>();
const captured = new Map<string,ResponseCapture>();
const receipts = new Map<string,Receipt>();
const replayChecked = new Set<string>();
const replayFaults: string[] = [];
let requests = 0;
let retries = 0;
let stopped: string | undefined;

function toResponse(response:ResponseCapture) {
  if (response.status === null) throw Error("Recorded Anthropic transport failure");
  return new Response(response.body,{status:response.status});
}

async function replay(job:Job, post:string) {
  const id = idFor(job);
  const recorded = await optional<Receipt>(raw+"/anthropic/"+id+".json");
  if (!recorded) throw Error("Unattempted slot");
  assert.deepEqual(job,recorded.job);
  assert.equal(sha(post),recorded.post_sha256);
  const original = recorded.reused_from
    ? await read<Receipt>(raw+"/anthropic/"+recorded.reused_from+".json") : recorded;
  assert.equal(original.post_sha256,recorded.post_sha256);
  const last = original.attempts.at(-1);
  if (!last) {
    replayChecked.add(id);
    throw Error("Recorded Anthropic stop");
  }
  const capture = await read<ResponseCapture>(raw+"/anthropic/"+last.filename);
  assert.equal(capture.body === null ? null : sha(capture.body),last.response_body_sha256);
  replayChecked.add(id);
  return toResponse(capture);
}

globalThis.fetch = async (input, init) => {
  assert.equal(input,"https://api.anthropic.com/v1/messages");
  const job = scope.getStore();
  assert(job && typeof init?.body === "string");
  const post = init.body;
  const value = JSON.parse(post);
  assert.equal(value.model,model);
  assert(!value.tools && !value.tool_choice);
  const id = idFor(job);
  posts.set(id,post);
  if (!live) {
    try {
      return await replay(job,post);
    } catch (error) {
      if (!replayChecked.has(id)) replayFaults.push(id);
      throw error;
    }
  }

  const otherId = idFor({...job,arm:job.arm === "baseline" ? "candidate" : "baseline"});
  const memo = post === posts.get(otherId) ? captured.get(otherId) : undefined;
  const receipt: Receipt = {job, post_sha256:sha(post), attempts:[], disposition:"provider_stopped"};
  if (memo?.status === 200) {
    receipt.reused_from = otherId;
    receipt.disposition = "received";
    await seal(raw+"/anthropic/"+id+".json",receipt);
    receipts.set(id,receipt);
    return toResponse(memo);
  }

  let response: ResponseCapture = {status:null, body:null, request_id:null};
  for (let attempt=1; attempt<=2 && !stopped; attempt++) {
    const started_at = stamp();
    requests++;
    try {
      const result = await provider(input,init);
      response = {status:result.status,body:await result.text(),request_id:result.headers.get("request-id")};
    } catch {
      response = {status:null,body:null,request_id:null};
    }
    const filename = id+".attempt-"+attempt+".json";
    await seal(raw+"/anthropic/"+filename,response);
    receipt.attempts.push({started_at,captured_at:stamp(),status:response.status,request_id:response.request_id,
      response_body_sha256:response.body === null ? null : sha(response.body),filename});
    receipt.disposition = response.status === null ? "transport_error" : "received";
    if ([401,402,403,404].includes(response.status ?? 0) ||
        /credit balance is too low|insufficient (?:credits|balance)|billing hard limit|quota.{0,20}exhaust/i.test(response.body ?? "")) {
      stopped = "authorization_or_quota";
    }
    if (stopped || attempt === 2 || retries >= 10 ||
        (response.status !== null && ![408,429,500,502,503,504,529].includes(response.status))) break;
    retries++;
    await pause(2500);
  }
  await seal(raw+"/anthropic/"+id+".json",receipt);
  receipts.set(id,receipt);
  captured.set(id,response);
  return toResponse(response);
};

const promptIds = new Map(prompts.map(p=>[p.text,p.id]));
const sourceRequests = new Map<string,GeneratorRequest["sources"]>();
const simulatorFor = (arm:Arm) => createSimulator({
  businesses, cacheDir:cache+"/"+arm, ...(arm === "candidate" && {appendedSourceIds:appended}),
  generators:{[engine]:{
    id:generator.id,
    async generate(request) {
      const prompt = promptIds.get(request.prompt);
      assert(prompt);
      const job = {arm,prompt,run:request.run};
      sourceRequests.set(idFor(job),request.sources);
      return scope.run(job,()=>generator.generate(request));
    },
  }},
});
const simulators = Object.fromEntries(arms.map(arm=>[arm,simulatorFor(arm)])) as Record<Arm,ReturnType<typeof simulatorFor>>;
const rows = {} as Record<Arm,AnswerRecord[]>;
for (const arm of arms) rows[arm] = [];
let verified = 0;
for (const [i,prompt] of prompts.entries()) {
  const requestPrompt: Prompt = {
    ...prompt, qualifier:"", phrasing:"conversational", split:"holdout", fast_mode:false,
  };
  for (const arm of (i % 2 ? ["candidate","baseline"] as const : arms)) {
    rows[arm].push(...await simulators[arm]([requestPrompt],sets[arm],options));
  }
  for (const run of [0,1,2]) {
    const base = sourceRequests.get(idFor({arm:"baseline",prompt:prompt.id,run})) ?? [];
    const candidate = sourceRequests.get(idFor({arm:"candidate",prompt:prompt.id,run})) ?? [];
    assert.deepEqual(candidate.slice(0,base.length),base);
    assert.equal(base.length,sets.baseline.context[prompt.id]!.length);
    assert.equal(candidate.length,sets.candidate.context[prompt.id]!.length);
    verified++;
  }
  if (live) console.log("Haiku",i+1,"/",prompts.length,"provider attempts",requests);
}
const generation = {model,version,settings, options, generator_sha256:sha(generator.id), requests, retries,
  stopped:stopped??null, verified_shared_order_slots:verified, finished_at:stamp()};
if (live) {
  const artifacts:Record<string,string> = {};
  const receiptHashes = await Promise.all([...receipts].sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0)
    .map(async ([id])=>[id,sha(await readFile(raw+"/anthropic/"+id+".json"))] as const));
  for (const [name,item] of Object.entries({ "baseline-rows":rows.baseline, "candidate-rows":rows.candidate,
    "anthropic-index":Object.fromEntries(receiptHashes), generation })) {
    await seal(raw+"/"+name+".json",item);
    artifacts[name+".json"] = sha(json(item));
  }
  for (const name of ["frozen","candidate","evidence-seal","discovery-seal","discovery-links","generation-started"]) {
    artifacts[name+".json"] = sha(await readFile(raw+"/"+name+".json"));
  }
  await seal(raw+"/predictions-seal.json",{sealed_at:stamp(),artifacts});
} else {
  assert.deepEqual(replayFaults,[]);
  assert.deepEqual([...replayChecked].sort(),Object.keys(await read(raw+"/anthropic-index.json")).sort());
  for (const arm of arms) {
    const old = await read<AnswerRecord[]>(raw+"/"+arm+"-rows.json");
    assert.equal(old.length,rows[arm].length);
    for (const [i,row] of rows[arm].entries()) {
      const expected = old[i]!;
      assert.deepEqual({...row,created_at:expected.created_at},expected);
    }
  }
}
console.log(mode,"complete",JSON.stringify(generation));

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import type { AnswerRecord, SnapshotSet } from "../../../src/shared/types.js";
import { digest, discovery, json, load, queries, raw, seal, sha, stamp } from "./common.js";
import { readFreeze, type Requests } from "./freeze.js";
import { endpoint, simulation, slot, type Job, type Post } from "./requests.js";

type Envelope = {status:number|null; body:string|null; request_id:string|null};
type Attempt = {started_at:string; captured_at:string; status:number|null; request_id:string|null;
  response_body_sha256:string|null; filename:string; envelope_sha256?:string};
type OwnerReceipt = {job:Job & {arm:string}; post_sha256:string; attempts:Attempt[];
  reused_from?:string; disposition:string};
type OwnerSeal = {sealed_at:string; artifacts:Record<string,string>};
type LocalReceipt = {postSha:string|null; disposition:"new"|"reuse"|"no_request"|"stopped";
  attempts:Attempt[]; originalReceiptSha?:string; carrierReceiptSha?:string};
type Predictions = {sealedAt:string; treatmentSealSha:string; ownerSealSha:string|null;
  disposition:"generated"|"below_threshold"; artifacts:Record<string,string>;
  generation:Record<string,unknown>};
const anthropic = () => raw+"/anthropic";
const ownerAnthropic = discovery+"/anthropic";
const toResponse = (result: Envelope|null) => {
  if (result?.status==null) return new Response(null,{status:502});
  return new Response(result.body,{status:result.status});
};
const omitRegistry = (row: AnswerRecord) => ({...row,businesses_mentioned_in_order:[]});

async function attemptEnvelope(directory: string, attempt: Attempt) {
  assert(/^[\w.-]+\.json$/.test(attempt.filename) && !attempt.filename.includes(".."));
  const result = await load<Envelope>(directory+"/"+attempt.filename,attempt.envelope_sha256);
  assert.equal(result.status,attempt.status);
  assert.equal(result.request_id,attempt.request_id);
  assert.equal(result.body===null?null:sha(result.body),attempt.response_body_sha256);
  return result;
}

async function owner(requests: Requests, generatorSha: string) {
  const path = discovery+"/predictions-seal.json";
  const prediction = await load<OwnerSeal>(path);
  const fromOwner = async <T>(file: string) => {
    assert.match(prediction.artifacts[file] ?? "",/^[a-f\d]{64}$/);
    return load<T>(discovery+"/"+file,prediction.artifacts[file]);
  };
  assert.equal(prediction.artifacts["frozen.json"],await digest(discovery+"/frozen.json"));
  const rows = await fromOwner<AnswerRecord[]>("baseline-rows.json");
  const index = await fromOwner<Record<string,string>>("anthropic-index.json");
  const generation = await fromOwner<{generator_sha256:string}>("generation.json");
  assert.equal(generatorSha,generation.generator_sha256);
  assert.deepEqual(rows.map(slot),requests.map(slot));
  const verified = new Map<string,{result:Envelope|null; receiptSha:string;carrierSha:string;stopped:boolean}>();
  const original = async (key: string, run: Requests[number], arm: string) => {
    assert.match(index[key]??"",/^[a-f\d]{64}$/);
    const receipt = await load<OwnerReceipt>(ownerAnthropic+"/"+key+".json",index[key]);
    assert.deepEqual(receipt.job,{prompt:run.prompt,run:run.run,arm});
    assert.equal(receipt.post_sha256,run.baseline);
    return receipt;
  };
  for (const run of requests) {
    if (!run.baseline) continue;
    const key = slot(run)+"-baseline";
    const receipt = await original(key,run,"baseline");
    let carrier = receipt;
    if (receipt.reused_from) {
      // The owner alternated arms and sometimes stored the identical baseline envelope under the other arm.
      assert.equal(receipt.reused_from,slot(run)+"-candidate");
      assert.equal(receipt.attempts.length,0);
      carrier = await original(receipt.reused_from,run,"candidate");
      assert(!carrier.reused_from && carrier.attempts.at(-1)?.status===200);
    }
    const last = carrier.attempts.at(-1);
    const result = last ? await attemptEnvelope(ownerAnthropic,last) : null;
    verified.set(slot(run),{result,receiptSha:index[key]!,carrierSha:index[receipt.reused_from??key]!,
      stopped:receipt.disposition==="provider_stopped"});
  }
  return {rows,verified,sha:await digest(path),sealedAt:prediction.sealed_at};
}

export async function readPredictions() {
  const predictions = await load<Predictions>(raw+"/predictions-seal.json");
  assert.equal(await digest(raw+"/treatment-seal.json"),predictions.treatmentSealSha);
  for (const [name,hash] of Object.entries(predictions.artifacts)) {
    assert(["prediction-rows.json","receipts.json"].includes(name));
    assert.equal(await digest(raw+"/"+name),hash);
  }
  return predictions;
}

async function run(replay: boolean) {
  process.umask(0o077);
  const frozen = await readFreeze();
  const old = replay ? await readPredictions() : undefined;
  const treatmentSealSha = await digest(raw+"/treatment-seal.json");
  if (frozen.changedQuestions<5) {
    if (old) assert.equal(old.disposition,"below_threshold");
    else await seal(raw+"/predictions-seal.json",{sealedAt:stamp(),treatmentSealSha,ownerSealSha:null,
      disposition:"below_threshold",artifacts:{},generation:{requests:0,retries:0}});
    console.log("No generation. Fewer than five requests changed.");
    return;
  }
  assert(!process.env.ANTHROPIC_BASE_URL?.trim());
  if (replay) process.env.ANTHROPIC_API_KEY = "offline-replay";
  else assert(process.env.ANTHROPIC_API_KEY?.trim(),"Surfaced project Keychain key missing");
  const questions = await queries();
  const candidate = await load<SnapshotSet>(raw+"/candidate.json");
  const {appended} = await load<{appended:string[]}>(raw+"/decisions.json");
  const requests = await load<Requests>(raw+"/requests.json");
  const baseline = await owner(requests,frozen.generatorSha);
  if (old) assert.equal(old.ownerSealSha,baseline.sha);
  const startedAt = stamp();
  if (!replay) {
    await seal(raw+"/prediction-started.json",{startedAt,treatmentSealSha,ownerSealSha:baseline.sha});
    await mkdir(anthropic(),{mode:0o700});
  }

  const originalRows = new Map(baseline.rows.map(row=>[slot(row),row]));
  const requestIndex = new Map(requests.map(row=>[slot(row),row]));
  const receipts = new Map<string,LocalReceipt>();
  const expected = replay ? await load<Record<string,LocalReceipt>>(raw+"/receipts.json") : undefined;
  let providerAttempts=0, retries=0, stopped="";
  const usage: Record<string,number> = {};
  const providerIds = new Set<string>();
  const collectUsage = (result: Envelope) => {
    if (result.request_id) {
      assert(!providerIds.has(result.request_id),"Duplicate Anthropic request ID");
      providerIds.add(result.request_id);
    }
    if (result.status===200 && result.body) {
      const counts = JSON.parse(result.body).usage ?? {};
      for (const [key,value] of Object.entries(counts)) {
        if (typeof value==="number") usage[key]=(usage[key]??0)+value;
      }
    }
  };

  async function collect(job: Job, post: Post, init: RequestInit, provider: typeof fetch) {
    const key = slot(job);
    const sealed = requestIndex.get(key)!;
    assert.equal(post.hash,sealed.candidate);
    if (sealed.baseline===post.hash) {
      const reuse = baseline.verified.get(key)!;
      receipts.set(key,{postSha:post.hash,disposition:reuse.result?"reuse":"stopped",attempts:[],
        originalReceiptSha:reuse.receiptSha,carrierReceiptSha:reuse.carrierSha});
      return toResponse(reuse.result);
    }
    if (expected) {
      const previous = expected[key]!;
      assert.equal(previous.postSha,post.hash);
      assert(["new","stopped"].includes(previous.disposition));
      let result = null;
      for (const attempt of previous.attempts) {
        result = await attemptEnvelope(anthropic(),attempt);
        collectUsage(result);
      }
      providerAttempts+=previous.attempts.length;
      retries+=Math.max(previous.attempts.length-1,0);
      receipts.set(key,previous);
      return toResponse(result);
    }

    const receipt: LocalReceipt = {postSha:post.hash,disposition:"stopped",attempts:[]};
    let result: Envelope|null = null;
    for (let attempt=1; attempt<=2 && !stopped; attempt++) {
      const attemptStarted = stamp();
      providerAttempts++;
      assert(providerAttempts<=frozen.changedSlots+10);
      try {
        const response = await provider(endpoint,attempt===1?init:{...init,signal:AbortSignal.timeout(180_000)});
        result = {status:response.status,body:await response.text(),request_id:response.headers.get("request-id")};
      } catch {
        result = {status:null,body:null,request_id:null};
      }
      const capturedAt = stamp();
      const filename = key+".attempt-"+attempt+".json";
      await seal(anthropic()+"/"+filename,result);
      receipt.attempts.push({started_at:attemptStarted,captured_at:capturedAt,status:result.status,request_id:result.request_id,
        response_body_sha256:result.body===null?null:sha(result.body),filename,envelope_sha256:sha(json(result))});
      receipt.disposition = "new";
      collectUsage(result);
      if ([401,402,403,404].includes(result.status??0) ||
          /credit balance is too low|insufficient (?:credits|balance)|billing hard limit|quota.{0,20}exhaust/i.test(result.body??"")) {
        stopped = "authorization_or_quota";
      }
      if (stopped || attempt===2 || retries>=10 ||
          (result.status!==null && ![408,429,500,502,503,504,529].includes(result.status))) break;
      await delay(2500);
      if (stopped || retries>=10) break;
      retries++;
    }
    receipts.set(key,receipt);
    return toResponse(result);
  }

  const actual = await simulation(questions,candidate,appended,collect);
  assert.equal(actual.generatorSha,frozen.generatorSha);
  const rows = actual.rows.map(row=>{
    const key = slot(row);
    const sealed = requestIndex.get(key)!;
    assert.equal(actual.posts.get(key)?.hash??null,sealed.candidate);
    if (!sealed.candidate) receipts.set(key,{postSha:null,disposition:"no_request",attempts:[]});
    const receipt = receipts.get(key)!;
    if (sealed.baseline===sealed.candidate) {
      const original = omitRegistry(originalRows.get(key)!);
      if (baseline.verified.get(key)?.result?.status===200) {
        assert.deepEqual([row.status,row.raw_text,row.cited_urls,row.error],
          [original.status,original.raw_text,original.cited_urls,original.error]);
      }
      return original;
    }
    if (receipt.disposition==="stopped") return {...row,error:"Anthropic stopped before attempt"};
    if (receipt.attempts.at(-1)?.status===null) return {...row,error:"Claude Haiku simulator request failed"};
    return row;
  });
  assert.equal(receipts.size,requests.length);
  const ordered = Object.fromEntries(requests.map(item=>[slot(item),receipts.get(slot(item))!]));
  const flows = Object.values(ordered);
  const generation = {startedAt,finishedAt:stamp(),ownerSealedAt:baseline.sealedAt,
    scheduled:frozen.changedSlots,requests:providerAttempts,retries,stopped:stopped||null,usage,
    new:flows.filter(row=>row.disposition==="new").length,
    reused:flows.filter(row=>row.disposition==="reuse").length,
    reusedSuccessful:[...receipts].filter(([key,row])=>
      row.disposition==="reuse" && baseline.verified.get(key)?.result?.status===200).length,
    noRequest:flows.filter(row=>row.disposition==="no_request").length,
    skipped:flows.filter(row=>row.disposition==="stopped").length};
  assert.equal(generation.requests,generation.new+generation.retries);
  if (old) {
    assert.deepEqual(ordered,expected);
    const priorRows = await load<AnswerRecord[]>(raw+"/prediction-rows.json");
    assert.deepEqual(rows.map((row,i)=>({...row,created_at:priorRows[i]!.created_at})),priorRows);
    for (const key of ["scheduled","requests","retries","usage","new","reused","reusedSuccessful","noRequest","skipped"] as const) {
      assert.deepEqual(generation[key],old.generation[key]);
    }
  } else {
    await seal(raw+"/prediction-rows.json",rows);
    await seal(raw+"/receipts.json",ordered);
    await seal(raw+"/predictions-seal.json",{sealedAt:stamp(),treatmentSealSha,ownerSealSha:baseline.sha,
      disposition:"generated",artifacts:{"prediction-rows.json":sha(json(rows)),"receipts.json":sha(json(ordered))},generation});
  }
  console.log(JSON.stringify(old?.generation??generation));
}

if (process.argv[1]?.endsWith("/predict.ts")) {
  assert(["collect","replay"].includes(process.argv[2]??""));
  await run(process.argv[2]==="replay");
}

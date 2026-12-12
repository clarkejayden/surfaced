import assert from "node:assert/strict";
import { copyFile, readdir, rename, readFile, writeFile } from "node:fs/promises";
import { stripHighlights } from "../../../src/engines/string.js";
import { findMentions } from "../../../src/scoring/match.js";
import type { AnswerRecord, Business } from "../../../src/shared/types.js";
import { type Capture, json, optional, packet, prompts, raw, read, seal, sha, where } from "./evidence.js";

type Status = "ok" | "no_answer" | "error" | "missing";
type Block = {type:string; text?:string; items?:string[]|null; header?:string[]|null; rows?:Array<string[]|null>|null};
type Google = {declined?:boolean; text?:string; markdown?:string; blocks?:Block[]|null};

function visible(text: string) {
  return stripHighlights(text)
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[^]*?-->/g, "")
    .replace(/^\s*(?:\[\^?\d+\]|\[[^\]]+\]):[ \t].*$/gm, "")
    .replace(/^\s*(?:#{1,6}\s*)?(?:citations|sources|related links)\s*:?[ \t]*$(?:\n[^]*)/im, "")
    .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, "")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/\[\^?\d+(?:[\s,–-]+\d+)*\]/g, "")
    .replace(/<?(?:https?:\/\/|www\.)[^\s>]+>?/gi, "")
    .replace(/<[^>\n]*>/g, "")
    .replace(/(?:\*\*|__|[`])/g, "").trim();
}

function render(answer: Google) {
  if (!answer.blocks?.length) return visible(answer.text || answer.markdown || "");
  const lines = answer.blocks.flatMap(block => {
    switch (block.type) {
      case "heading":
      case "paragraph": return [block.text ?? ""];
      case "list": return block.items ?? [];
      case "table": return [block.header, ...(block.rows ?? [])].flatMap(row => row?.join(" | ") ?? []);
      default: return [];
    }
  });
  return visible(lines.join("\n"));
}

function googleClass(answer: Google | null, status: string | undefined) {
  if (!status) return {status:"missing", reason:"unattempted", text:""} as const;
  if (status==="error") return {status:"error", reason:"tool_error", text:""} as const;
  if (!answer) return {status:"no_answer", reason:"no_ai_mode_surface", text:""} as const;
  const text = render(answer);
  if (answer.declined || /^(?:sorry[, ]+)?(?:i (?:can(?:not|'t)|could(?: not|n't)|was unable to)|there (?:are no|is no))\s+(?:find|provide|help|answer|any|enough|specific|results|verified)/i.test(text) &&
      !/\n/.test(text)) return {status:"no_answer", reason:"declined", text} as const;
  if (!/[\p{L}]/u.test(text)) return {status:"no_answer", reason:"no_visible_prose", text} as const;
  return {status:"ok", reason:"visible_prose", text} as const;
}

function haikuResult(row: AnswerRecord | undefined, hadSource: boolean) {
  if (!row || row.error === "Anthropic stopped before attempt")
    return {status:"missing", reason:"unattempted", text:""} as const;
  if (row.status==="error") return {status:"error", reason:row.error?.startsWith("Invalid simulator") ?
    "invalid_output" : "generation_error", text:""} as const;
  const text = visible(row.raw_text);
  if (!hadSource) return {status:"no_answer", reason:"no_frozen_sources", text:""} as const;
  if (row.status==="no_answer") return {status:"no_answer", reason:"abstention", text:""} as const;
  if (!/[\p{L}]/u.test(text)) return {status:"no_answer", reason:"no_visible_prose", text:""} as const;
  return {status:"ok", reason:"visible_prose", text} as const;
}

const arms = ["baseline","candidate"] as const;
const hashes = async (path: string) => sha(await readFile(path));
const businesses = await read<Business[]>(raw+"/businesses.json");
const panel = await read<string[]>(packet+"/../pastis-replication/panel-ids.json");
const panelSet = new Set(panel);
const labels = (status:Status,text:string) => ({
  status, mentions:status==="ok"?findMentions(text,businesses).filter(id=>panelSet.has(id)):[],
});
const prediction = await read<{sealed_at:string; artifacts:Record<string,string>}>(raw+"/predictions-seal.json");
for (const [name,digest] of Object.entries(prediction.artifacts)) {
  assert.equal(await hashes(raw+"/"+name),digest);
}
const predictionIndex = await read<Record<string,string>>(raw+"/anthropic-index.json");
const generation = await read<{requests:number;retries:number}>(raw+"/generation.json");
const rowsByArm = Object.fromEntries(await Promise.all(arms.map(async arm=>[arm,
  await read<AnswerRecord[]>(raw+"/"+arm+"-rows.json")] as const))) as Record<typeof arms[number],AnswerRecord[]>;
const sets = {
  baseline:await read<import("../../../src/shared/types.js").SnapshotSet>(raw+"/frozen.json"),
  candidate:await read<import("../../../src/shared/types.js").SnapshotSet>(raw+"/candidate.json"),
};

type AttemptEnvelope = {
  captured_at:string; started_at:string; args:Record<string,unknown>; thread_sha256?:string;
  envelope:{ id:number; result?:{ structuredContent?:Record<string,unknown>; isError?:boolean }; error?:unknown } | null;
};
const transportIds = new Set<string>();
async function verifyString<T>(kind:string,key:string,expectedArgs?:Record<string,unknown>) {
  const path = raw+"/"+kind+"/"+key+".json";
  const capture = await optional<Capture<T>>(path);
  if (!capture) return;
  assert.equal(capture.id,key);
  if (expectedArgs) assert.deepEqual(capture.args,expectedArgs);
  const receipts = [];
  for (let attempt=1; attempt<=(capture.attempt ?? 0); attempt++) {
    const receiptPath = raw+"/"+kind+"/"+key+".attempt-"+attempt+".json";
    const receiptHash = await hashes(receiptPath);
    const receipt = await read<AttemptEnvelope>(receiptPath);
    const identity = receipt.envelope?.id != null
      ? receipt.thread_sha256 ? receipt.thread_sha256+":"+receipt.envelope.id : receiptHash : null;
    if (identity !== null) {
      assert(!transportIds.has(identity), "A String transport identity was reused");
      transportIds.add(identity);
    }
    assert.deepEqual(receipt.args,capture.args);
    if (kind === "reference") assert(Date.parse(receipt.started_at)>=Date.parse(prediction.sealed_at)
      && Date.parse(receipt.started_at)>=Date.parse(forecastReceipt.sealed_at));
    if (attempt === capture.attempt) {
      assert.equal(receiptHash,capture.receipt_sha256);
      assert.equal(receipt.captured_at,capture.captured_at);
      const body = receipt.envelope?.result?.structuredContent;
      if (capture.status === "ok") {
        assert(body && !receipt.envelope!.result!.isError);
        assert.deepEqual(capture.data,kind === "reference" ? body.aiMode ?? null : body);
      }
    }
    receipts.push({receipt_sha256:receiptHash,transport_identity_sha256:identity?sha(identity):null,
      started_at:receipt.started_at,captured_at:receipt.captured_at});
  }
  return {capture, capture_sha256:await hashes(path), receipts};
}

type ProviderReceipt = {
  job:{arm:string; prompt:string; run:number}; post_sha256:string; reused_from?:string;
  disposition:string;
  attempts:Array<{
    started_at:string;captured_at:string;status:number|null;response_body_sha256:string|null;
    request_id:string|null;filename:string;
  }>;
};
let requestCount = 0;
let retries = 0;
const requestIds = new Set<string>();
async function verifyClaude(arm:string,prompt:string,run:number) {
  const key = [prompt,run,arm].join("-");
  const path = raw+"/anthropic/"+key+".json";
  const receipt = await optional<ProviderReceipt>(path);
  if (!receipt) return null;
  assert.equal(await hashes(path),predictionIndex[key]);
  assert.deepEqual(receipt.job,{arm,prompt,run});
  if (receipt.reused_from) {
    const other = await read<ProviderReceipt>(raw+"/anthropic/"+receipt.reused_from+".json");
    assert.equal(other.post_sha256,receipt.post_sha256);
    assert.equal(other.job.run,run);
    assert.equal(other.job.prompt,prompt);
    assert.notEqual(other.job.arm,arm);
    assert.equal(other.attempts.at(-1)?.status,200);
    assert.equal(receipt.attempts.length,0);
  }
  const attempts = [];
  for (const attempt of receipt.attempts) {
    const capture = await read<{status:number|null;body:string|null;request_id:string|null}>(raw+"/anthropic/"+attempt.filename);
    assert.equal(capture.request_id,attempt.request_id);
    if (capture.request_id) {
      assert(!requestIds.has(capture.request_id));
      requestIds.add(capture.request_id);
    }
    assert.equal(capture.status,attempt.status);
    assert.equal(capture.body === null ? null : sha(capture.body),attempt.response_body_sha256);
    let usage:Record<string,number>|undefined;
    if (capture.status === 200 && capture.body) {
      const provider = JSON.parse(capture.body);
      usage = Object.fromEntries(Object.entries(provider.usage ?? {})
        .filter((entry): entry is [string,number]=>typeof entry[1]==="number"));
    }
    const {request_id,...detail} = attempt;
    attempts.push({...detail,request_id_sha256:request_id?sha(request_id):null,usage});
  }
  requestCount += receipt.attempts.length;
  retries += Math.max(0,receipt.attempts.length-1);
  return {post_sha256:receipt.post_sha256,disposition:receipt.disposition,
    reused_from:receipt.reused_from??null,attempts};
}

async function modelSlot(arm:typeof arms[number],p:typeof prompts[number],i:number,run:number) {
  const row = rowsByArm[arm][3*i+run]!;
  assert.equal(row.prompt,p.id);
  assert.equal(row.run,run);
  const transport = await verifyClaude(arm,p.id,run);
  const answer = transport?.disposition==="provider_stopped" ?
    {...haikuResult(undefined,true),reason:"provider_stopped"} :
    haikuResult(row,sets[arm].context[p.id]!.length>0);
  return { label:labels(answer.status,answer.text), details:{status:answer.status,reason:answer.reason,
    text_sha256:answer.text?sha(answer.text):null,created_at:row.created_at,transport} };
}

if (process.argv[2] === "freeze-model-labels") {
  const output = [];
  for (const [i,p] of prompts.entries()) {
    for (const run of [0,1,2]) {
      const baseline = (await modelSlot("baseline",p,i,run)).label;
      const candidate = (await modelSlot("candidate",p,i,run)).label;
      output.push({prompt:p.id,run,baseline,candidate});
    }
  }
  assert.equal(generation.requests,requestCount);
  assert.equal(generation.retries,retries);
  await seal(raw+"/model-labels.json",output);
  console.log("Sealed 90 pairs of blind prediction labels before reference collection");
  process.exit(0);
}
const frozenModelLabels = await read<Array<{
  prompt:string;run:number;baseline:ReturnType<typeof labels>;candidate:ReturnType<typeof labels>;
}>>(raw+"/model-labels.json");
const forecastReceipt = await read<{sealed_at:string; artifacts:Record<string,string>}>(raw+"/forecast-seal.json");
for (const [name,digest] of Object.entries(forecastReceipt.artifacts)) {
  assert.equal(await hashes(raw+"/"+name),digest);
}

const observations = [];
const slots = [];
const sources = [];
const ordinary = [];
const pageReceipts = [];
const intentQueries = await read<Record<string,string[]>>(packet+"/intent-queries.json");
for (const [key,text] of [
  ...prompts.map(p=>[p.id,p.text] as const),
  ...Object.entries(intentQueries).flatMap(([intent,queries])=>queries.map((q,i)=>[intent+"."+(i+1),q] as const)),
]) {
  const verified = await verifyString<unknown>("ordinary",key,{...where,query:text});
  ordinary.push({key,status:verified?.capture.status??"missing",capture_sha256:verified?.capture_sha256??null,
    attempts:verified?.receipts??[]});
}
const plan = await read<{pages:Array<{key:string;args:Record<string,unknown>}>}>(raw+"/ranked-evidence.json");
for (const page of plan.pages) {
  const verified = await verifyString<{statusCode:number}>("pages",page.key,page.args);
  pageReceipts.push({key:page.key,status:verified?.capture.status??"missing",
    destination_status:verified?.capture.data?.statusCode??null,
    capture_sha256:verified?.capture_sha256??null,attempts:verified?.receipts??[]});
}
for (const [i,p] of prompts.entries()) {
  const source = Object.fromEntries(arms.map(arm=>{
    const ids = sets[arm].context[p.id]!;
    const match = new Set(ids.flatMap(id=>findMentions(sets[arm].snapshots[id]!.markdown,businesses)));
    return [arm,{count:ids.length,mentions:panel.filter(venue=>match.has(venue))}];
  })) as Record<typeof arms[number], {count:number;mentions:string[]}>;
  sources.push({prompt:p.id,...source});
  for (const run of [0,1,2]) {
    const key = p.id+"-"+run;
    const verified = await verifyString<Google>("reference",key,{...where,query:p.text,aiMode:true});
    const google = googleClass(verified?.capture.data??null,verified?.capture.status);
    const googleLabel = labels(google.status,google.text);
    const modelLabels = {} as Record<typeof arms[number],ReturnType<typeof labels>>;
    const modelSlots = [];
    for (const arm of arms) {
      const expected = frozenModelLabels[3*i+run]!;
      assert.equal(expected.prompt,p.id);
      assert.equal(expected.run,run);
      const model = await modelSlot(arm,p,i,run);
      assert.deepEqual(expected[arm], model.label);
      modelLabels[arm] = model.label;
      modelSlots.push([arm,model.details] as const);
    }
    observations.push({prompt:p.id,run,google:googleLabel,...modelLabels});
    slots.push({prompt:p.id,run,google:{status:google.status,reason:google.reason,
      capture_sha256:verified?.capture_sha256??null,attempts:verified?.receipts??[],
      text_sha256:google.text?sha(google.text):null},...Object.fromEntries(modelSlots)});
  }
}

assert.equal(generation.requests,requestCount);
assert.equal(generation.retries,retries);
const budgetDirectory = raw+"/string-budget";
const balances = [];
for (const name of (await readdir(budgetDirectory)).filter(n=>/^20.*\.json$/.test(n)).sort()) {
  const path = budgetDirectory+"/"+name;
  const record = await read<{result?:{structuredContent?:{spent:number; asOf:string};isError?:boolean}}>(path);
  const data = record.result?.structuredContent;
  if (typeof data?.spent === "number" && !record.result?.isError) {
    balances.push({spent:data.spent,as_of:data.asOf,sha256:await hashes(path)});
  }
}
const opening = balances[0];
const closing = balances.at(-1);
const balanceSummary = opening && closing ? {
  account_spend_delta_usd:Number((closing.spent-opening.spent).toFixed(6)),
  opening_as_of:opening.as_of,closing_as_of:closing.as_of,verified_balance_reads:balances.length,
  opening_sha256:opening.sha256,closing_sha256:closing.sha256,
  scope:"Account-level metered change, which can include concurrent activity",
} : null;
const stringStages = Object.fromEntries(await Promise.all(["ordinary","pages","reference"].map(async stage=>{
  const names = (await readdir(raw+"/"+stage).catch(()=>[])).filter(n=>n.startsWith("collection-")).sort();
  return [stage,await Promise.all(names.map(name=>read(raw+"/"+stage+"/"+name)))] as const;
})));
const result = {
  string_balance:balanceSummary, string_stages:stringStages,
  precollection_commit:"968be5b11e71b67588e7861d0d50ffc2d9da0409",
  registry_sha256:await hashes(raw+"/businesses.json"),registry_count:businesses.length,
  generation, predictions_seal:prediction, predictions_seal_sha256:await hashes(raw+"/predictions-seal.json"),
  forecast_seal:forecastReceipt, forecast_seal_sha256:await hashes(raw+"/forecast-seal.json"),
  settings:where, ordinary, pages:pageReceipts,
  evidence:await read(raw+"/evidence-seal.json"), discovery:await read(raw+"/discovery-seal.json"),
  observations_sha256:sha(json(observations)), sources_sha256:sha(json(sources)), slots,
  verified_string_envelopes_with_ids:transportIds.size,
};
for (const [name,value] of [["observations",observations],["source-check",sources],["collection-manifest",result]] as const) {
  const stage = raw+"/"+name+".tmp";
  await writeFile(stage,json(value));
  await rename(stage,packet+"/"+name+".json");
}
await copyFile(raw+"/calibrated-predictions.json",packet+"/calibrated-predictions.json");
console.log("Exported",observations.length,"planned slots after verifying private envelopes.");

import assert from "node:assert/strict";
import { stripHighlights } from "../../../src/engines/string.js";
import { findMentions } from "../../../src/scoring/match.js";
import type { AnswerRecord, Business, SnapshotSet } from "../../../src/shared/types.js";
import { digest, discovery, json, load, packet, queries, raw, seal, sha, stamp } from "./common.js";
import { readFreeze, type Requests } from "./freeze.js";
import { readPredictions } from "./predict.js";
import { slot } from "./requests.js";

// Match the original labeler's visible Haiku prose and missingness rules.
export function visible(text: string) {
  return stripHighlights(text)
    .replace(/\r\n?/g,"\n").replace(/<!--[^]*?-->/g,"")
    .replace(/^\s*(?:\[\^?\d+\]|\[[^\]]+\]):[ \t].*$/gm,"")
    .replace(/^\s*(?:#{1,6}\s*)?(?:citations|sources|related links)\s*:?[ \t]*$(?:\n[^]*)/im,"")
    .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g,"")
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g,"$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g,"$1")
    .replace(/\[\^?\d+(?:[\s,–-]+\d+)*\]/g,"")
    .replace(/<?(?:https?:\/\/|www\.)[^\s>]+>?/gi,"").replace(/<[^>\n]*>/g,"")
    .replace(/(?:\*\*|__|[`])/g,"").trim();
}

function classify(row: AnswerRecord, hadSource: boolean) {
  if (row.error==="Anthropic stopped before attempt") return {status:"missing",reason:"provider_stopped",text:""};
  if (row.status==="error") return {status:"error",reason:row.error?.startsWith("Invalid simulator")?
    "invalid_output":"generation_error",text:""};
  const text = visible(row.raw_text);
  if (!hadSource) return {status:"no_answer",reason:"no_frozen_sources",text:""};
  if (row.status==="no_answer") return {status:"no_answer",reason:"abstention",text:""};
  if (!/\p{L}/u.test(text)) return {status:"no_answer",reason:"no_visible_prose",text:""};
  return {status:"ok",reason:"visible_prose",text};
}

async function exportLabels() {
  const predictions = await readPredictions();
  const frozen = await readFreeze();
  const exportedAt = stamp();
  const prompts = await queries();
  // This is the only registry read in the experiment, guarded by the completed prediction seal above.
  const registry = await load<Business[]>(discovery+"/businesses.json",
    "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0");
  assert.equal(registry.length,148);
  const panel = new Set(await load<string[]>("cache/real/pastis-replication/panel-ids.json",
    "000a5f5bfca6c5a5ec867bbab2a62020ea0fe00a42b8353fdcd8507e2e99ff7f"));
  const match = (text: string) => findMentions(text,registry).filter(id=>panel.has(id));
  const baseline = await load<SnapshotSet>(discovery+"/frozen.json",frozen.baselineSha);
  const candidate = await load<SnapshotSet>(raw+"/candidate.json",frozen.artifacts["candidate.json"]);
  const requests = await load<Requests>(raw+"/requests.json",frozen.artifacts["requests.json"]);
  const rows = predictions.disposition==="generated" ?
    await load<AnswerRecord[]>(raw+"/prediction-rows.json",predictions.artifacts["prediction-rows.json"]) : [];
  const receipts = predictions.disposition==="generated" ?
    await load<Record<string,{disposition:string;postSha:string|null;attempts:unknown[]}>>(raw+"/receipts.json",
      predictions.artifacts["receipts.json"]) : {};
  const sources = prompts.map(prompt=>[baseline,candidate].map(set=>{
    const ids = set.context[prompt.id]!;
    const mentions = new Set(ids.flatMap(id=>match(set.snapshots[id]!.markdown)));
    return {count:ids.length,mentions:[...panel].filter(id=>mentions.has(id))};
  }));
  const slots = requests.map((request,i)=>{
    const {baseline:before,candidate:after} = request;
    const changed = before!==after;
    const row = rows[i];
    if (!row) return {changed,disposition:"not_generated"};
    assert.equal(slot(row),slot(request));
    const receipt = receipts[slot(request)]!;
    assert.equal(receipt.postSha,after);
    const {status,reason,text} = classify(row,sources[Math.floor(i/3)]![1]!.count>0);
    return {changed,status,reason,mentions:status==="ok"?match(text):[],disposition:receipt.disposition,
      attempts:receipt.attempts.length};
  });
  const {artifacts:_artifacts,implementation,...details} = frozen;
  const labels = {slots,sources};
  const receipt = {exportedAt,predictionSealedAt:predictions.sealedAt,
    predictionSealSha:await digest(raw+"/predictions-seal.json"),ownerSealSha:predictions.ownerSealSha,
    treatmentSealSha:predictions.treatmentSealSha,labelsSha:sha(json(labels)),treatment:details,
    implementation,generation:predictions.generation,disposition:predictions.disposition};
  await seal(packet+"/labels.json",labels);
  await seal(packet+"/receipt.json",receipt);
  console.log("Exported prediction-only labels and source coverage with no reference reads.");
}

if (process.argv[1]?.endsWith("/export.ts")) await exportLabels();

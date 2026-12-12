import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { readdir } from "node:fs/promises";
import type { SnapshotSet } from "../../../src/shared/types.js";
import { load, digest, sha, where } from "../pastis-passage-discovery/common.js";
import { urlIdentity, type Card, type Result } from "./passages.js";

export const packet="cache/real/pastis-exact-question";
export const raw="cache/raw/pastis-exact-question";
export const specs=[
  {id:"fresh-validation",tree:"claude-validation",prompts:"41e68bb9d931ed95591ccf273e8b60ab2c3fb820c9ddc49fbe23fd6023e06a41",
    seal:"e14259f4e2e18592786e051658eb2a3997511cb49f585d1c73797bbeebbfbbbf"},
  {id:"discovery-validation",tree:"discovery-validation",prompts:"0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41",
    seal:"a9a5c565451cd1d8303259f625c9988038b594fb6b4eee8a1ecc1418985e3921"},
];
export const archiveDir=(tree:string,id:string)=>join(process.env.SURFACED_WORKTREES??join(homedir(),".codex/worktrees"),tree,"surfaced/cache/raw/pastis-"+id);
type Q={id:string;text:string};
type PageRef={url:string;key:string;rank:number};
type Query={prompt:string;status:string;capture_sha256:string;results:Result[];publishers:PageRef[]};
type Seal={ranked_evidence_sha256:string;sha256:string;frozen_at:string;
  queries:Array<{prompt:string;capture_sha256:string;page_requests:{key:string;rank:number}[]}>;
  pages:Array<{key:string;sha256:string|null;destination_status:number|null;captured_at:string|null}>};
export type Bytes={collection:string;url:string;at:string;status:string;body:string;hash:string|null;capture:string};
type Capture<T>={id?:string;args:unknown;status:string;captured_at:string;data:T|null};
export async function archive(spec:typeof specs[number]) {
  const dir=archiveDir(spec.tree,spec.id);
  const questions=await load<Q[]>("cache/real/pastis-"+spec.id+"/prompts.json",spec.prompts);
  const seal=await load<Seal>(dir+"/evidence-seal.json",spec.seal);
  const plan=await load<{queries:Query[];pages:{key:string;args:{url:string;format:string}}[]}>(dir+"/ranked-evidence.json",seal.ranked_evidence_sha256);
  const baseline=await load<SnapshotSet>(dir+"/frozen.json",seal.sha256);
  const ids=questions.map(q=>q.id);
  assert.deepEqual(plan.queries.map(q=>q.prompt),ids);
  assert.deepEqual(seal.queries.map(q=>q.prompt),ids);
  assert.deepEqual(Object.keys(baseline.context),ids);
  assert.deepEqual(plan.pages.map(p=>p.key),seal.pages.map(p=>p.key));
  const cards=new Map<string,Card[]>();
  for (const [index,q] of plan.queries.entries()) {
    const meta=seal.queries[index]!;
    assert.equal(meta.capture_sha256,q.capture_sha256);
    const cap=await load<Capture<{places?:Card[]|null;results?:Result[]}>>(dir+"/ordinary/"+q.prompt+".json",meta.capture_sha256);
    assert.deepEqual(cap.args,{...where,query:questions[index]!.text});
    assert.equal(q.status,cap.status);
    assert(Date.parse(cap.captured_at)<=Date.parse(seal.frozen_at));
    if (cap.id) assert.equal(cap.id,q.prompt);
    const ranks=new Set<number>();
    for (const row of q.results) {
      assert(Number.isInteger(row.rank) && row.rank>=1 && row.rank<=8 && !ranks.has(row.rank));
      ranks.add(row.rank);
      const original=cap.data?.results?.[row.rank-1];
      // Resolutions are from the hash-pinned ranked plan, not live redirect lookups.
      assert(original && original.title===row.title && original.snippet===row.snippet,"ranked ordinary result mismatch");
    }
    assert.deepEqual(q.publishers.map(({key,rank})=>({key,rank})),meta.page_requests);
    for (const p of q.publishers) assert(sha(p.url)===p.key && q.results.some(r=>r.url===p.url && r.rank===p.rank));
    cards.set(q.prompt,(cap.data?.places??[]).slice(0,3).map((p,i)=>({rank:i+1,name:p.name??"",address:p.address,url:p.url})));
  }
  const pages:Bytes[]=[];
  for (const [i,p] of plan.pages.entries()) {
    const meta=seal.pages[i]!;
    assert.equal(p.key,sha(p.args.url)); assert.equal(p.args.format,"markdown");
    if (!meta.sha256) continue;
    const cap=await load<Capture<{body?:string;statusCode?:number}>>(dir+"/pages/"+p.key+".json",meta.sha256);
    assert.deepEqual(cap.args,p.args);
    assert.equal(cap.captured_at,meta.captured_at);
    assert(Date.parse(cap.captured_at)<=Date.parse(seal.frozen_at));
    assert.equal(cap.data?.statusCode??null,meta.destination_status);
    const body=cap.data?.body??"";
    pages.push({collection:spec.id,url:p.args.url,at:cap.captured_at,body,capture:meta.sha256,hash:body?sha(body):null,
      status:cap.status!=="ok"?"fetch-error":meta.destination_status!==200?"http-error":!body.trim()?"empty":"ok"});
  }
  return {id:spec.id,questions,plan:plan.queries,cards,baseline,pages,until:seal.frozen_at};
}

// These older captures were fetched by String from independently returned
// listing websites. Read only URL, capture time, status and body digests.
export async function officialArchive() {
  const dir=archiveDir("claude-accuracy","evidence-gated")+"/pages";
  const meta=await load<{candidates:{url?:string;fetched_at?:string;page_sha256?:string}[]}>("cache/real/pastis-evidence-gated/retrieval.json");
  const accepted=new Map(meta.candidates.filter(p=>p.url && p.page_sha256).map(p=>[p.url!,p]));
  const pages:Bytes[]=[];
  for (const file of (await readdir(dir)).sort()) {
    if (!/^[a-f\d]{64}\.json$/.test(file)) continue;
    const p=await load<{url:string;status:string;fetched_at:string;body?:string}>(join(dir,file));
    assert.equal(sha(p.url)+".json",file);
    const receipt=accepted.get(p.url);
    if (!receipt) continue;
    assert(p.status==="ok" && p.body && sha(p.body)===receipt.page_sha256 && p.fetched_at===receipt.fetched_at,"official byte receipt mismatch");
    pages.push({collection:"official",url:p.url,status:"ok",at:p.fetched_at,body:p.body,hash:receipt.page_sha256,capture:await digest(join(dir,file))});
  }
  return pages;
}
export function resolveBytes(pages:Bytes[],url:string,cohort:string,until:string) {
  const key=urlIdentity(url);
  if (!key) return;
  const order=(p:Bytes)=>p.collection===cohort?0:p.collection==="official"?2:1;
  return pages.filter(p=>urlIdentity(p.url)===key && Date.parse(p.at)<=Date.parse(until))
    .sort((a,b)=>Number(b.status==="ok")-Number(a.status==="ok") || order(a)-order(b) || b.at.localeCompare(a.at))[0];
}

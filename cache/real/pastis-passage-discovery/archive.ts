import assert from "node:assert/strict";
import { discovery, historical, digest, load, optional, originalPacket, queries, sha, where } from "./common.js";
import { eligiblePage, normalize, type Page, type Venue } from "./extract.js";
import type { SnapshotSet } from "../../../src/shared/types.js";

type Card = {name?:string; address?:string; category?:string};
type Ordinary = {places?:Card[] | null};
type PageBody = {statusCode:number; body:string};
type Capture<T> = {
  id:string; args:unknown; captured_at:string; status:string; data:T|null;
  attempt?:number; started_at?:string; receipt_sha256?:string; attempts?:Array<{captured_at:string;started_at:string;status:string}>;
};
type Seal = {
  frozen_at:string; sha256:string; ranked_evidence_sha256:string;
  pages:Array<{key:string; sha256:string|null; captured_at:string|null; destination_status:number|null}>;
  queries:Array<{prompt:string; capture_sha256:string|null; fetched_at:string|null;
    sources:Array<{id:string; sha256:string}>; page_requests:Array<{key:string; rank:number}>}>;
};
type Ranked = {
  pages:Array<{key:string; args:{url:string; format:string}}>;
  queries:Array<{prompt:string; results:Array<{url:string;rank:number}>;
    publishers:Array<{key:string;url:string;rank:number}>}>;
};

const time = (value: string) => {
  assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)));
  return Date.parse(value);
};

async function capture<T extends Ordinary|PageBody>(directory: string, kind: "ordinary"|"pages", key: string,
  args: unknown, frozenAt: string, expectedSha?: string|null, expectedTime?: string|null) {
  assert(/^[\w.-]+$/.test(key) && key!=="." && key!=="..");
  const path = directory+"/"+kind+"/"+key;
  const item = await optional<Capture<T>>(path+".json",expectedSha??undefined);
  if (!item) {
    assert(expectedSha==null,"Expected sealed capture absent");
    return;
  }
  assert.notEqual(expectedSha,null);
  if (directory===discovery || item.id!==undefined) assert.equal(item.id,key);
  else assert(typeof expectedSha==="string","Legacy capture requires sealed file identity");
  assert.deepEqual(item.args,args);
  assert(time(item.captured_at)<=time(frozenAt));
  if (expectedTime!==undefined) assert.equal(item.captured_at,expectedTime);
  if (directory===discovery) {
    assert(Number.isInteger(item.attempt) && item.attempt!>=1);
    assert.match(item.receipt_sha256!,/^[a-f\d]{64}$/);
    const receipt = await load<{args:unknown;captured_at:string;started_at:string;
      envelope:{id:number;result?:{isError?:boolean;structuredContent?:Ordinary & PageBody}}|null}>(
      path+".attempt-"+item.attempt+".json",item.receipt_sha256);
    assert.deepEqual(receipt.args,args);
    assert.equal(receipt.captured_at,item.captured_at);
    assert(time(receipt.started_at)<=time(receipt.captured_at));
    if (item.status==="ok") {
      assert(Number.isInteger(receipt.envelope?.id));
      const result = receipt.envelope!.result;
      assert(result?.structuredContent && !result.isError);
      if (kind==="ordinary") assert.deepEqual((item.data as Ordinary).places,result.structuredContent.places);
      else {
        assert.equal((item.data as PageBody).body,result.structuredContent.body);
        assert.equal((item.data as PageBody).statusCode,result.structuredContent.statusCode);
      }
    }
  } else {
    const attempt = item.attempts?.at(-1) ?? (item.started_at && Number.isInteger(item.attempt) ? {
      started_at:item.started_at,captured_at:item.captured_at,status:item.status,
    } : undefined);
    assert(attempt && time(attempt.started_at)<=time(attempt.captured_at));
    assert.equal(item.captured_at,attempt.captured_at);
    assert.equal(item.status,attempt.status);
  }
  return {item,captureSha:await digest(path+".json")};
}

type Question = {id:string; intent:string; text:string};
async function archive(directory: string, name: string, archiveOrder: number, exact: Question[], broad: Question[]) {
  const frozen = await load<Seal>(directory+"/evidence-seal.json");
  const ranked = await load<Ranked>(directory+"/ranked-evidence.json",frozen.ranked_evidence_sha256);
  assert.deepEqual(ranked.queries.map(entry=>entry.prompt),exact.map(query=>query.id));
  assert.deepEqual(frozen.queries.map(entry=>entry.prompt),exact.map(query=>query.id));
  assert.deepEqual(frozen.pages.map(entry=>entry.key),ranked.pages.map(entry=>entry.key));
  const origins = new Map<string,Page["origins"]>();
  for (const [index,entry] of ranked.queries.entries()) {
    assert.deepEqual(entry.publishers.map(({key,rank})=>({key,rank})),frozen.queries[index]!.page_requests);
    for (const publisher of entry.publishers) {
      assert.equal(sha(publisher.url),publisher.key);
      assert(entry.results.some(result=>result.url===publisher.url && result.rank===publisher.rank));
    }
    for (const {url,rank} of entry.results) {
      const prior = origins.get(url) ?? [];
      prior.push({prompt:entry.prompt,intent:exact[index]!.intent,rank});
      origins.set(url,prior);
    }
  }
  const venues: Venue[] = [];
  const ordinaryReceipts = [];
  for (const [index,question] of [...exact,...broad].entries()) {
    const meta = frozen.queries[index];
    const ordinary = await capture<Ordinary>(directory,"ordinary",question.id,{...where,query:question.text},
      frozen.frozen_at,meta?.capture_sha256,meta?.fetched_at);
    ordinaryReceipts.push({key:question.id,captureSha:ordinary?.captureSha??null,
      capturedAt:ordinary?.item.captured_at??null});
    if (ordinary?.item.status!=="ok") continue;
    for (const [rank,place] of (ordinary.item.data?.places ?? []).slice(0,10).entries()) {
      const {name,address,category} = place;
      if (!name?.trim() || !address?.trim() || !category?.trim()) continue;
      const key = normalize(name);
      if (key.length<4) continue;
      venues.push({key,name,address,category,cardRank:rank+1,archive:nameFor(directory),ordinaryKey:question.id,
        captureSha:ordinary.captureSha,capturedAt:ordinary.item.captured_at});
    }
  }
  const pages: Page[] = [];
  const pageReceipts = [];
  for (const [index,{key,args}] of ranked.pages.entries()) {
    const meta = frozen.pages[index]!;
    assert.equal(sha(args.url),key);
    assert.equal(args.format,"markdown");
    assert(ranked.queries.some(entry=>entry.publishers.some(publisher=>publisher.key===key)));
    const sourceOrigins = origins.get(args.url);
    assert(sourceOrigins?.length);
    const fetched = await capture<PageBody>(directory,"pages",key,args,frozen.frozen_at,meta.sha256,meta.captured_at);
    assert.equal(fetched?.item.data?.statusCode??null,meta.destination_status);
    const body = fetched?.item.data?.body;
    const bodySha = typeof body==="string" ? sha(body) : null;
    const eligible = !!body && fetched?.item.status==="ok" && meta.destination_status===200 && eligiblePage(args.url,body);
    pageReceipts.push({key,url:args.url,bodySha,captureSha:fetched?.captureSha??null,
      capturedAt:fetched?.item.captured_at??null,eligible,origins:sourceOrigins});
    if (eligible) pages.push({key,body,bodySha:bodySha!,url:args.url,captureSha:fetched.captureSha,
      capturedAt:fetched.item.captured_at,archive:name,archiveOrder,origins:sourceOrigins});
  }
  return {frozen,venues,pages,receipt:{archive:name,directory,evidenceSealSha:await digest(directory+"/evidence-seal.json"),
    rankedPlanSha:frozen.ranked_evidence_sha256,ordinary:ordinaryReceipts,pages:pageReceipts}};
}

const nameFor = (directory: string) => directory===discovery ? "discovery" : "fresh";
export async function inputs() {
  const questions = await queries();
  const intentQueries = await load<Record<string,string[]>>(originalPacket+"/intent-queries.json",
    "24ab1264be38714e7411db44841521f6b878f26d013ec1aace42d8571c36c153");
  const broad = Object.entries(intentQueries).flatMap(([intent,texts])=>
    texts.map((text,index)=>({id:intent+"."+(index+1),intent,text})));
  const prior = await load<Question[]>("cache/real/pastis-fresh-validation/prompts.json",
    "41e68bb9d931ed95591ccf273e8b60ab2c3fb820c9ddc49fbe23fd6023e06a41");
  const current = await archive(discovery,"discovery",0,questions,broad);
  const previous = await archive(historical,"fresh",1,prior,[]);
  const baseline = await load<SnapshotSet>(discovery+"/frozen.json",current.frozen.sha256);
  assert.deepEqual(Object.keys(baseline.context),questions.map(q=>q.id));
  for (const item of current.frozen.queries) {
    assert.deepEqual(item.sources.map(({id})=>id),baseline.context[item.prompt]);
    for (const {id,sha256} of item.sources) assert.equal(sha(baseline.snapshots[id]!.markdown),sha256);
  }
  const allCards = [...current.venues,...previous.venues];
  const venues = [...new Map(allCards.reverse().map(venue=>[venue.key,venue])).values()];
  return {questions,baseline,venues,pages:[...current.pages,...previous.pages],
    archives:[current.receipt,previous.receipt]};
}

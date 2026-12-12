import assert from "node:assert/strict";
import type { Snapshot, SnapshotSet } from "../../../src/shared/types.js";
import { sha } from "../pastis-passage-discovery/common.js";
import { eligible, extract, ownerTitle, plan, challenge, type Card, type Destination, type Result, type Hit } from "./passages.js";
import type { Bytes } from "./archive.js";

export type Decision={channel:string;rank:number;url:string;status:string;collection?:string;capture?:string;
  bodySha?:string|null;at?:string;hit?:Hit};
const slotKey=(channel:string,rank:number)=>channel+"-"+rank;
export function build(question:string, sources:Snapshot[], results:Result[], cards:Card[], originalRanks:number[],
  lookup:(url:string)=>Bytes|undefined, originalPlan=false) {
  const cardRanks=new Set(sources.flatMap(s=>s.retrieval?.channel==="local_pack"?[s.retrieval.rank]:[]));
  const exactCards=cards.filter(c=>cardRanks.has(c.rank));
  const organic=results.map(r=>({channel:"organic" as const,title:r.title??"",rank:r.rank,url:r.url}));
  const owners=organic.map(ownerTitle).filter((name):name is string=>!!name);
  const targets=originalPlan ? organic.filter(r=>originalRanks.includes(r.rank)) : plan(results,exactCards,cardRanks);
  assert(targets.length<=3);
  const bound=new Map<string,{src:Destination;hit?:Hit;at:string;retain:boolean}>();
  let remaining=sources.reduce((n,s)=>n+(s.retrieval?.channel==="organic"?s.retrieval.page?.markdown.length??0:0),0);
  const budget=remaining;
  const decisions:Decision[]=[];
  // Reserve legacy text on the planned, unchanged slots before admitting new text.
  const drafts=targets.map(src=>{
    const page=lookup(src.url);
    const old=sources.find(s=>s.retrieval?.channel==="organic" && s.retrieval.rank===src.rank && s.url===src.url);
    const previous=old?.retrieval?.channel==="organic"?old.retrieval.page:undefined;
    const allowed=eligible(src.url);
    const hit=allowed && page?.status==="ok" ? extract(question,src,exactCards,page.body,"page",owners)[0] : undefined;
    const retain=!!previous && !hit && src.channel==="organic";
    if (retain) remaining-=previous!.markdown.length;
    return {src,page,hit,retain,previous,allowed};
  });
  for (const {src,page,hit,retain,previous,allowed} of drafts) {
    const receipt:Decision={channel:src.channel,rank:src.rank,url:src.url,
      status:!allowed?"excluded-host":!page?"missing-bytes":page.status!=="ok"?page.status:
        challenge.test(page.body.trimStart().replace(/^[#*\s]+/,""))?"challenge":"no-bound-passage"};
    if (page) Object.assign(receipt,{collection:page.collection,capture:page.capture,bodySha:page.hash,at:page.at});
    let keep=retain;
    if (hit && hit.text.length<=Math.min(2500,remaining)) {
      remaining-=hit.text.length; receipt.hit=hit; receipt.status="selected";
    } else if (hit) {
      receipt.status="budget";
      if (previous && previous.markdown.length<=remaining) {keep=true; remaining-=previous.markdown.length;}
    }
    if (keep || receipt.hit) bound.set(slotKey(src.channel,src.rank),{src,hit:receipt.hit,at:page?.at??previous!.fetched_at!,retain:keep});
    decisions.push(receipt);
  }
  const output=sources.map(source=>{
    const r=source.retrieval!;
    if (r.channel==="local_pack") {
      const choice=bound.get(slotKey("card",r.rank));
      if (!choice?.hit) return source;
      return {id:sha(JSON.stringify([source.id,choice.src.url,choice.hit.text])),kind:"publisher" as const,
        url:choice.src.url,markdown:choice.hit.text,fetched_at:choice.at};
    }
    const choice=bound.get(slotKey("organic",r.rank));
    if (choice?.retain || (!choice && !r.page)) return source;
    const page=choice?.hit?{markdown:choice.hit.text,fetched_at:choice.at}:undefined;
    const markdown=r.snippet+(page?"\n\nFetched page text\n"+page.markdown:"");
    return {...source,id:sha(JSON.stringify([source.id,markdown])),markdown,retrieval:{
      channel:r.channel,rank:r.rank,snippet:r.snippet,...(page?{page}:{})}};
  });
  const snippets=organic.flatMap(src=>{
    if (!eligible(src.url)) return [];
    const snippet=results.find(r=>r.rank===src.rank)?.snippet;
    // A truncated or neighboring result cannot supply the end of this claim.
    const hit=snippet && extract(question,src,exactCards,snippet,"snippet",owners)[0];
    return hit?[{rank:src.rank,url:src.url,hit}]:[];
  });
  assert(remaining>=0 && remaining<=budget && output.length===sources.length);
  return {output,decisions,snippets,budget,used:budget-remaining};
}

export function append(set:SnapshotSet,id:string,sources:Snapshot[]) {
  set.context[id]=sources.map(s=>s.id);
  for (const s of sources) set.snapshots[s.id]=s;
}

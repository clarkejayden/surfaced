// Post-gate diagnostics only. The primary seal, scores and snapshots are never written here.
import assert from "node:assert/strict";
import { join } from "node:path";
import { archive, archiveDir, officialArchive, packet, raw, specs, resolveBytes } from "./archive.js";
import { eligible, extract, ownerTitle, plan, type Destination } from "./passages.js";
import { digest, json, load, seal, sha } from "../pastis-passage-discovery/common.js";
import type { Decision } from "./treatment.js";

type LegacySearch = {results:({url:string;page_text?:string;page_fetched_at?:string}|null)[]};
const legacyRoot=archiveDir("2a-iteration","replication");
const older=[
  [join(legacyRoot,"searches.json"),"434b780e0fe9bb4146c9b82e4ebc85edb9db46b1a4f463f30ff567e54d6f7f04"],
  [join(legacyRoot,"../pastis-retrieval-check/fresh/searches.json"),"a198751bb3d0be34f0ed5e96b79ceb68a082db459659831f525f5def04b737a3"],
  [join(legacyRoot,"../pastis-retrieval-check/tuning/searches.json"),"a750838793f5d04d1becfdc5d24be7d040c22d8cf660dbac9ce40a59c8c8131d"],
] as const;
const fragments=[];
for (const [path,hash] of older) {
  const searches=await load<Record<string,LegacySearch>>(path,hash);
  for (const search of Object.values(searches)) for (const r of search.results) {
    if (r?.page_text && r.page_fetched_at && eligible(r.url)) {
      fragments.push({url:r.url,body:r.page_text,at:r.page_fetched_at,collection:"partial",hash:sha(r.page_text),capture:hash,status:"ok"});
    }
  }
}
// First publisher link of the requested category. The new request gets at most
// one same-host child lookup per official page. Do not enumerate cached URLs
// to discover links or make requests to fill cache misses.
const interests:Record<string,RegExp[]> = {
  cheap_eats:[/menu/i], date_night:[/reserv/i,/menu/i,/hours/i],
  drinks:[/wine|cocktail|drink|beverage/i,/menu/i,/hours/i],
  group_dinner:[/private.din|group.din|parties|private.event|large.part/i,/reserv/i,/menu/i],
  quick_lunch:[/lunch/i,/menu/i,/hours/i],
};
function child(src:Destination,body:string,intent:string) {
  const parent=new URL(src.url);
  for (const pattern of interests[intent]??[]) {
    for (const [,name,link] of body.matchAll(/(?<!!)\[([^\]\n]+)\]\(<?([^\s)>]+)>?\)/g)) {
      let url:URL;
      try { url=new URL(link!,parent); } catch { continue; }
      url.hash="";
      if (url.hostname===parent.hostname && url.href!==parent.href && !url.search && eligible(url.href) &&
          !/\.(?:jpe?g|png|svg|zip)$/i.test(url.pathname) && pattern.test(name+" "+url.pathname)) return url.href;
    }
  }
}
const mode=process.argv[2];
assert(mode==="write" || mode==="verify");
const cohorts=await Promise.all(specs.map(archive));
const full=[...cohorts.flatMap(c=>c.pages),...await officialArchive()];
const rows=[];
const frozen=await load<{files:Record<string,string>}>(packet+"/evidence-seal.json");
for (const c of cohorts) {
  const file=c.id+"-receipt.json";
  const receipts=await load<{id:string;primary:Decision[]}[]>(raw+"/"+file,frozen.files[file]);
  const prompts=await load<{intent:string}[]>("cache/real/pastis-"+c.id+"/prompts.json",specs.find(s=>s.id===c.id)!.prompts);
  const stats={primaryMissingOrFailed:0,recoveredPartial:0,partialPassages:0,officialRootsWithBytes:0,childPlanned:0,childWithBytes:0,childPassages:0};
  for (const [i,q] of c.questions.entries()) {
    const ranked=c.plan[i]!;
    const cardRanks=new Set(c.baseline.context[q.id]!.map(id=>c.baseline.snapshots[id]!.retrieval!)
      .filter(r=>r.channel==="local_pack").map(r=>r.rank));
    const cards=c.cards.get(q.id)!.filter(card=>cardRanks.has(card.rank));
    const urls=plan(ranked.results,cards,cardRanks);
    const owners=ranked.results.map(r=>ownerTitle({...r,title:r.title??"",channel:"organic"})).filter((n):n is string=>!!n);
    const receipt=receipts[i]!;
    assert.equal(receipt.id,q.id);
    assert.deepEqual(urls.map(s=>sha(s.url)),receipt.primary.map(d=>sha(d.url)));
    for (const [idx,s] of urls.entries()) {
      const d=receipt.primary[idx]!;
      if (["missing-bytes","http-error","fetch-error","empty"].includes(d.status)) {
        stats.primaryMissingOrFailed++;
        const page=resolveBytes(fragments,s.url,c.id,c.until);
        if (page) {
          stats.recoveredPartial++;
          if (extract(q.text,s,cards,page.body,"page",owners).length) stats.partialPassages++;
        }
      }
      if (s.channel!=="card") continue;
      const root=resolveBytes(full,s.url,c.id,c.until);
      if (root?.status!=="ok") continue;
      stats.officialRootsWithBytes++;
      const link=child(s,root.body,prompts[i]!.intent);
      if (!link) continue;
      stats.childPlanned++;
      const page=resolveBytes(full,link,c.id,c.until);
      if (page?.status!=="ok") continue;
      stats.childWithBytes++;
      if (extract(q.text,{...s,url:link},cards,page.body,"page",owners).length) stats.childPassages++;
    }
  }
  rows.push({cohort:c.id,...stats});
}
const value={primarySeal:await digest(packet+"/evidence-seal.json"),legacySearchHashes:older.map(([,hash])=>hash),cohorts:rows};
if (mode==="write") await seal(packet+"/fallback.json",value);
else assert.equal(await digest(packet+"/fallback.json"),sha(json(value)));
console.log(json(rows));

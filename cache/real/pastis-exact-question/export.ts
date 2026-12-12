// Run after the evidence seal. Only panel IDs, counts, public question IDs and
// hashes may leave the private cache. No provider, browser or credential used.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { findMentions } from "../../../src/scoring/match.js";
import { modelGenerator } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SnapshotSet } from "../../../src/shared/types.js";
import { digest, load, sha, seal, json } from "../pastis-passage-discovery/common.js";
import { publisherProse } from "../pastis-intent-excerpts/excerpt.js";
import { archive, archiveDir, officialArchive, specs, packet, raw, resolveBytes } from "./archive.js";
import { eligible } from "./passages.js";
import type { Decision } from "./treatment.js";

const mode=process.argv[2];
assert(mode==="write" || mode==="verify");
const evidence=await load<{rules:Record<string,string>;files:Record<string,string>}>(packet+"/evidence-seal.json");
assert.equal(await digest(packet+"/evidence-seal.json"),"e317b7cccb548b6ef2b691a4c1b9ce7a494b6db68fbe48ac0d69bb845b70d197");
for (const [file,hash] of Object.entries(evidence.files)) assert.equal(await digest(raw+"/"+file),hash);
const panel=await load<string[]>("cache/real/pastis-replication/panel-ids.json");
assert(panel.length===11 && new Set(panel).size===11);
const registry=await load<Business[]>(archiveDir(specs[0]!.tree,specs[0]!.id)+"/businesses.json",
  "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0");
const scoringRegistry=registry.filter(b=>panel.includes(b.id));
assert.equal(scoringRegistry.length,panel.length);
const labels=(strings:string[])=>[...new Set(strings.flatMap(s=>findMentions(s,scoringRegistry)))].sort();
const count=(items:string[])=>items.reduce<Record<string,number>>((c,key)=>{c[key]=(c[key]??0)+1;return c;},{});
process.env.SIMULATOR_GOOGLE_PROVIDER="anthropic";
process.env.CACHE_ONLY="1";
const engine="google_ai_mode";
const model=modelGenerator(engine);
assert.equal(sha(model.id),"8f98192c7eaa614846d27a2dedd082985115431c6483d2d822414ae36fb244ca");
const cachedGenerator={id:model.id,generate:async()=>{throw Error("offline only");}};
const cohorts=await Promise.all(specs.map(archive));
const pages=[...cohorts.flatMap(c=>c.pages),...await officialArchive()];
type Receipt={id:string;ordinary:string;baselineBudget:number;primaryUsed:number;originalUsed:number;
  primary:Decision[];original:Decision[];snippets:{hit:{name:string}}[]};
const output=[];
for (const [index,c] of cohorts.entries()) {
  const spec=specs[index]!;
  const dir=archiveDir(spec.tree,spec.id);
  const primary=await load<SnapshotSet>(raw+"/"+spec.id+"-primary.json");
  const original=await load<SnapshotSet>(raw+"/"+spec.id+"-original.json");
  const receipt=await load<Receipt[]>(raw+"/"+spec.id+"-receipt.json");
  const passage=archiveDir("passage-discovery","passage-discovery");
  const caches=spec.id==="fresh-validation" ? [dir+"/haiku-generator",archiveDir("intent-retrieval","intent-excerpts")+"/generator"] :
    [dir+"/generator/baseline",dir+"/generator/candidate",
      ...(await readdir(passage)).filter(n=>n.startsWith("simulator-")).sort().map(n=>join(passage,n))];
  const prompts=c.questions as Prompt[];
  const options={engine,orders:3,seed:19} as const;
  // Replay both published control inputs through the actual simulator. Compare
  // rendered answers privately. Invalid provider outputs were never cached.
  const manifest=await load<{slots:{prompt:string;run:number;haiku?:{row_file_sha256:string}}[];
    predictions_seal?:{artifacts:Record<string,string>}}>("cache/real/pastis-"+spec.id+"/collection-manifest.json",
      spec.id==="fresh-validation"?"1cf1b921f61be6deca24a0d6767f1e0ea9c43afa2ddc4c1f4ab107d3994bd775":"1ad882bba6d7dc8344fd6d587118f2b74301a9c1ad7cedba8021bfe95c2bfecd");
  const controlRows=manifest.predictions_seal ? await load<AnswerRecord[]>(dir+"/baseline-rows.json",
    manifest.predictions_seal.artifacts["baseline-rows.json"]) : (await Promise.all(prompts.map((q,i)=>
    load<AnswerRecord[]>(dir+"/haiku/"+q.id+".json",manifest.slots[3*i]!.haiku!.row_file_sha256)))).flat();
  const control=createSimulator({businesses:registry,generators:{[engine]:cachedGenerator},cacheDir:caches[0]!});
  for (const set of [c.baseline,original]) {
    const replayed=await control(prompts,set,options);
    for (const [index,actual] of replayed.entries()) {
      const prior=controlRows[index]!;
      assert(actual.prompt===prior.prompt && actual.run===prior.run,"archived control slot mismatch");
      if (prior.status==="error") assert.equal(actual.error,"Simulator cache miss in CACHE_ONLY mode");
      else assert(actual.status===prior.status && sha(actual.raw_text)===sha(prior.raw_text),"archived model output mismatch");
    }
  }
  // This is the normal simulator cache key and shuffle. A miss never triggers a generation.
  const hits=new Map<string,{status:string;mentions:string[]}>();
  for (const cacheDir of caches) {
    const sim=createSimulator({businesses:registry,generators:{[engine]:cachedGenerator},cacheDir});
    const rows=await sim(prompts,primary,options);
    for (const row of rows) {
      if (row.status==="error") {
        assert.equal(row.error,"Simulator cache miss in CACHE_ONLY mode"); continue;
      }
      const key=row.prompt+"/"+row.run;
      if (!hits.has(key)) hits.set(key,{status:row.status,mentions:labels([row.raw_text.replace(/https?:\/\/\S+/g,"")])});
    }
  }
  for (const [i,q] of c.questions.entries()) {
    const r=receipt[i]!; assert.equal(r.id,q.id);
    const snapshots=(set:SnapshotSet)=>set.context[q.id]!.map(id=>set.snapshots[id]!);
    const base=snapshots(c.baseline), candidate=snapshots(primary), sensitivity=snapshots(original);
    const wireInput=(ss:typeof base)=>JSON.stringify(ss.map(s=>[s.url,s.markdown]));
    const same=wireInput(base)===wireInput(candidate);
    const summarize=(choices:Decision[])=>{
      const available=choices.flatMap(d=>{
        if (!eligible(d.url) || !d.bodySha || !["selected","budget","no-bound-passage"].includes(d.status)) return [];
        const page=resolveBytes(pages,d.url,c.id,c.until);
        assert(page && d.capture===page.capture && d.bodySha===sha(page.body));
        return [page];
      });
      return {
        statuses:count(choices.map(d=>d.status)),
        channelStatuses:count(choices.map(d=>d.channel+"/"+d.status)),
        byteSources:count(available.map(p=>p.collection)),
        bound:labels(choices.flatMap(d=>d.hit?[d.hit.name]:[])),
        eligibleFullProse:labels(available.map(p=>publisherProse(p.body).map(x=>x.text).join("\n"))),
      };
    };
    output.push({cohort:spec.id,id:q.id,ordinaryOK:r.ordinary==="ok",
      slots:base.length,budget:r.baselineBudget,used:r.primaryUsed,same,
      baseline:labels(base.map(s=>s.markdown)),candidate:labels(candidate.map(s=>s.markdown)),
      originalPlan:labels(sensitivity.map(s=>s.markdown)),originalSame:wireInput(base)===wireInput(sensitivity),
      scaffold:labels(base.map(s=>s.retrieval?.channel==="organic"?s.retrieval.snippet:s.markdown)),
      primary:summarize(r.primary),original:summarize(r.original),
      exactSnippetBound:labels(r.snippets.map(s=>s.hit.name)),exactSnippetCount:r.snippets.length,
      replay:[0,1,2].map(run=>hits.get(q.id+"/"+run)??null)});
  }
}
const derivative={evidenceSeal:await digest(packet+"/evidence-seal.json"),panel,questions:output};
if (mode==="write") await seal(packet+"/source-labels.json",derivative);
else assert.equal(sha(json(derivative)),await digest(packet+"/source-labels.json"),"derivative mismatch");
console.log("Verified source labels and cache-only simulator lookup for "+output.length+" questions.");

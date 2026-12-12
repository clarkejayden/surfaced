import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import type { SnapshotSet } from "../../../src/shared/types.js";
import { digest, json, load, seal, sha } from "../pastis-passage-discovery/common.js";
import { archive, officialArchive, packet, raw, resolveBytes, specs } from "./archive.js";
import { append, build } from "./treatment.js";

const mode=process.argv[2];
assert(mode==="freeze" || mode==="replay","use freeze or replay");
await mkdir(raw,{recursive:true, mode:0o700});
const cohorts=await Promise.all(specs.map(archive));
const pages=[...cohorts.flatMap(c=>c.pages),...await officialArchive()];
const hashes:Record<string,string>={};
async function save(name:string,value:unknown) {
  const dest=raw+"/"+name;
  if (mode==="freeze") await seal(dest,value);
  else assert.equal(sha(json(value)),await digest(dest),"private evidence replay mismatch: "+name);
  hashes[name]=sha(json(value));
}
for (const c of cohorts) {
  const primary:SnapshotSet={id:"exact-"+c.id,context:{},snapshots:{}};
  const original:SnapshotSet={id:"exact-original-"+c.id,context:{},snapshots:{}};
  const receipt=[];
  for (const [i,q] of c.questions.entries()) {
    const ranked=c.plan[i]!;
    const before=c.baseline.context[q.id]!.map(id=>c.baseline.snapshots[id]!);
    const make=(locked:boolean)=>build(q.text,before,ranked.results,c.cards.get(q.id)!,ranked.publishers.map(p=>p.rank),
      url=>resolveBytes(pages,url,c.id,c.until),locked);
    const a=make(false), b=make(true);
    append(primary,q.id,a.output); append(original,q.id,b.output);
    receipt.push({id:q.id,ordinary:ranked.status,ordinarySha:ranked.capture_sha256,baselineBudget:a.budget,
      primaryUsed:a.used,originalUsed:b.used,primary:a.decisions,original:b.decisions,snippets:a.snippets});
  }
  await save(c.id+"-primary.json",primary); await save(c.id+"-original.json",original);
  await save(c.id+"-receipt.json",receipt);
}
const rules=["protocol.md","passages.ts","archive.ts","treatment.ts","freeze.ts"];
const receipt={rules:Object.fromEntries(await Promise.all(rules.map(async file=>[file,await digest(packet+"/"+file)]))),
  archives:Object.fromEntries(specs.map(s=>[s.id,s.seal])),files:hashes};
// The reference was sealed before scoring. A later synthetic-case fix may
// replay this study only if every input, selection and snapshot byte agrees.
const locked=await load<typeof receipt>(packet+"/evidence-seal.json");
assert.deepEqual(receipt.archives,locked.archives);
assert.deepEqual(receipt.files,locked.files);
if (mode==="freeze") await seal(raw+"/seal.json",receipt);
else {
  const recorded=sha(await readFile(raw+"/seal.json"));
  assert([sha(json(receipt)),sha(json(locked))].includes(recorded),"unknown execution seal");
}
console.log(mode+" verified "+cohorts.reduce((n,c)=>n+c.questions.length,0)+" exact ordinary questions against "+sha(json(locked)));

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { inputs } from "./archive.js";
import { digest, discovery, json, load, packet, raw, seal, sha, stamp } from "./common.js";
import { extend, extract, normalize, urlKey } from "./extract.js";
import { dry, simulation, slot, verifyWire } from "./requests.js";

const freezeFiles = ["candidate.json","corpus.json","decisions.json","requests.json"] as const;
export const algorithmFiles = [
  ...["protocol.md","common.ts","archive.ts","extract.ts","requests.ts","freeze.ts","predict.ts"].map(f=>packet+"/"+f),
  ...["generate.ts","simulate.ts","results-cache.ts"].map(f=>"src/simulator/"+f),
  "src/util/providers.ts",
];
export type Frozen = {
  sealedAt:string; baselineSha:string; generatorSha:string; artifacts:Record<string,string>;
  implementation:Record<string,string>; changedQuestions:number; changedSlots:number;
  extendedSources:number; appendedSources:number; passageCount:number; archivedPages:number;
  eligiblePages:number; distinctVenues:number; qualifyingPassages:number;
};
export type Requests = Array<{prompt:string;run:number;baseline:string|null;candidate:string|null}>;

export async function readFreeze() {
  const frozen = await load<Frozen>(raw+"/treatment-seal.json");
  for (const name of freezeFiles) assert.equal(await digest(raw+"/"+name),frozen.artifacts[name]);
  assert.deepEqual(Object.keys(frozen.implementation),algorithmFiles);
  for (const path of algorithmFiles) assert.equal(await digest(path),frozen.implementation[path]);
  assert.equal(await digest(discovery+"/frozen.json"),frozen.baselineSha);
  return frozen;
}

async function freeze(replay: boolean) {
  process.umask(0o077);
  process.env.ANTHROPIC_API_KEY = "offline-dry-render";
  await mkdir(raw,{recursive:true,mode:0o700});
  const existing = replay ? await readFreeze() : undefined;
  const start = stamp();
  // A concurrent builder must not accidentally overwrite a treatment or start a second run.
  if (!replay) await seal(raw+"/treatment-started.json",{startedAt:start});
  const {questions,baseline,venues,pages,archives} = await inputs();
  const terms = [...new Set(questions.flatMap(query=>query.terms.map(normalize)))];
  const passages = pages.flatMap(page=>extract(page,venues,terms));
  const {treatment,appended,decisions} = extend(baseline,questions,passages);
  const base = await simulation(questions,baseline,[],dry);
  const candidate = await simulation(questions,treatment,appended,dry);
  assert.equal(candidate.generatorSha,base.generatorSha);
  const requests: Requests = [];
  for (const {prompt,selected} of decisions) {
    const original = baseline.context[prompt]!.map(id=>baseline.snapshots[id]!);
    const additions = selected.map(({passage,extended,key})=>({text:passage.text,url:passage.page.url,extended,
      priorUrl:original.find(source=>urlKey(source.url)===key)?.url}));
    for (const run of [0,1,2]) {
      const key = slot({prompt,run});
      const before = base.posts.get(key);
      const after = candidate.posts.get(key);
      verifyWire(before,after,additions);
      requests.push({prompt,run,baseline:before?.hash??null,candidate:after?.hash??null});
    }
  }
  const changed = requests.filter(row=>row.baseline!==row.candidate);
  const changedQuestions = new Set(changed.map(row=>row.prompt)).size;
  assert.equal(changed.length,3*changedQuestions);
  assert.equal(changedQuestions,decisions.filter(row=>row.selected.length).length);
  const artifacts = {"candidate.json":treatment,"corpus.json":archives,"decisions.json":{appended,decisions},
    "requests.json":requests};
  const report: Frozen = {
    sealedAt:existing?.sealedAt??stamp(),baselineSha:await digest(discovery+"/frozen.json"),
    generatorSha:candidate.generatorSha,
    artifacts:Object.fromEntries(Object.entries(artifacts).map(([name,value])=>[name,sha(json(value))])),
    implementation:Object.fromEntries(await Promise.all(algorithmFiles.map(async path=>[path,await digest(path)]))),
    changedQuestions,changedSlots:changed.length,
    extendedSources:decisions.flatMap(row=>row.selected).filter(item=>item.extended).length,
    appendedSources:appended.length,passageCount:decisions.reduce((total,row)=>total+row.selected.length,0),
    archivedPages:archives.reduce((total,archive)=>total+archive.pages.length,0),
    eligiblePages:pages.length,distinctVenues:venues.length,qualifyingPassages:passages.length,
  };
  if (existing) assert.deepEqual(report,existing);
  else {
    for (const [name,value] of Object.entries(artifacts)) await seal(raw+"/"+name,value);
    // Stamp after the candidate artifacts exist.
    report.sealedAt = stamp();
    await seal(raw+"/treatment-seal.json",report);
  }
  const {implementation:_implementation,artifacts:_artifacts,...summary} = report;
  console.log(JSON.stringify(summary));
}

if (process.argv[1]?.endsWith("/freeze.ts")) {
  assert(["freeze","replay"].includes(process.argv[2]??""));
  await freeze(process.argv[2]==="replay");
}

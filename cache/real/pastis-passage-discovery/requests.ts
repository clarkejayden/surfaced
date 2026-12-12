import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtemp } from "node:fs/promises";
import { modelGenerator, type GeneratorRequest } from "../../../src/simulator/generate.js";
import { createSimulator } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Prompt, SnapshotSet } from "../../../src/shared/types.js";
import { raw, sha, type Query } from "./common.js";

export type Job = {prompt:string; run:number};
export type Post = {hash:string; wire:Wire};
type Wire = {query:string; sources:Array<{url:string; passages:Array<{id:string; text:string}>}>};
type Capture = (job:Job, post:Post, init:RequestInit, provider:typeof fetch) => Promise<Response>;
export const slot = ({prompt,run}: Job) => prompt+"-"+run;
export const options = {engine:"google_ai_mode",orders:3,seed:19} as const;
export const endpoint = "https://api.anthropic.com/v1/messages";

export async function simulation(queryList: Query[], set: SnapshotSet, appended: string[], handle: Capture) {
  assert(!process.env.ANTHROPIC_BASE_URL?.trim(),"Unexpected Anthropic endpoint override");
  process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
  process.env.CACHE_ONLY = "0";
  const model = modelGenerator(options.engine);
  const [kind,name,version] = JSON.parse(model.id);
  assert.deepEqual([kind,name,version],["passage-citations-anthropic-v1","claude-haiku-5-5","2026-10-21"]);
  const scope = new AsyncLocalStorage<Job>();
  const posts = new Map<string,Post>();
  const faults: unknown[] = [];
  const provider = globalThis.fetch;
  globalThis.fetch = async (url,init) => {
    try {
      assert.equal(url,endpoint);
      assert.equal(init?.method,"POST");
      const job = scope.getStore();
      assert(job && typeof init?.body==="string");
      const body = JSON.parse(init.body);
      assert.equal(body.model,name);
      assert.equal(new Headers(init.headers).get("anthropic-version"),version);
      assert.equal(body.tools,undefined);
      assert.equal(body.tool_choice,undefined);
      const wire: Wire = JSON.parse(body.messages[0].content);
      const post = {hash:sha(init.body),wire};
      assert(!posts.has(slot(job)),"Duplicate logical slot");
      posts.set(slot(job),post);
      return await handle(job,post,init,provider);
    } catch (error) {
      faults.push(error);
      throw error;
    }
  };
  const names = new Map(queryList.map(query=>[query.text,query.id]));
  const rows: AnswerRecord[] = [];
  try {
    const run = createSimulator({
      // Registry only supplies post-render labels. Use a synthetic placeholder until prediction freeze.
      businesses:[{id:"placeholder",name:"__passage_discovery_placeholder__",aliases:[],domains:[]}],
      cacheDir:await mkdtemp(raw+"/simulator-"),
      appendedSourceIds:new Set(appended),
      generators:{[options.engine]:{id:model.id,generate(request: GeneratorRequest) {
        const prompt = names.get(request.prompt);
        assert(prompt);
        return scope.run({prompt,run:request.run},()=>model.generate(request));
      }}},
    });
    for (const query of queryList) {
      const prompt: Prompt = {...query,qualifier:"",phrasing:"conversational",split:"holdout",fast_mode:false};
      rows.push(...await run([prompt],set,options));
    }
  } finally {
    globalThis.fetch = provider;
  }
  if (faults.length) throw faults[0];
  return {rows,posts,generatorSha:sha(model.id)};
}

export const dry = async () => new Response(null,{status:400});

export function verifyWire(before: Post|undefined, after: Post|undefined, additions: Array<{text:string; url:string; extended:boolean; priorUrl?:string}>) {
  if (!additions.length) {
    assert.equal(before?.hash??null,after?.hash??null);
    return;
  }
  assert(after);
  assert.notEqual(before?.hash,after.hash);
  const original = before?.wire.sources ?? [];
  if (before) assert.equal(before.wire.query,after.wire.query);
  const newSources = additions.filter(item=>!item.extended);
  assert.equal(after.wire.sources.length,original.length+newSources.length);
  const verified = new Set<string>();
  for (const [index,source] of original.entries()) {
    const treatment = after.wire.sources[index]!;
    assert.equal(source.url,treatment.url);
    assert.deepEqual(source.passages,treatment.passages.slice(0,source.passages.length));
    const addition = additions.find(item=>item.extended && item.priorUrl===source.url && !verified.has(item.url));
    if (treatment.passages.length===source.passages.length) continue;
    assert(addition);
    assert.deepEqual(treatment.passages.slice(source.passages.length).map(p=>p.text),[addition.text]);
    verified.add(addition.url);
  }
  for (const [index,item] of newSources.entries()) {
    const treatment = after.wire.sources[original.length+index]!;
    assert.deepEqual([treatment.url,treatment.passages.map(p=>p.text)],[item.url,[item.text]]);
    verified.add(item.url);
  }
  assert.equal(verified.size,additions.length);
}

import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { stripHighlights } from "../../../src/engines/string.js";
import { findMentions } from "../../../src/scoring/match.js";
import type { AnswerRecord, Business } from "../../../src/shared/types.js";
import { type Capture, json, optional, packet, prompts, raw, read, seal, sha, stamp, where } from "./evidence.js";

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

async function sealReference() {
  const entries = [];
  for (const p of prompts) {
    for (const run of [0,1,2]) {
      const key = p.id+"-"+run;
      const path = raw+"/reference/"+key+".json";
      const capture = await optional<Capture<Google>>(path);
      const args = {...where,query:p.text,aiMode:true};
      if (capture) {
        assert.equal(capture.id,key);
        assert.deepEqual(capture.args,args);
      }
      const result = googleClass(capture?.data??null,capture?.status);
      entries.push({
        prompt:p.id, run, request_sha256:sha(JSON.stringify(["google-ai-mode",key,args])),
        capture_sha256:capture?sha(await readFile(path)):null, captured_at:capture?.captured_at??null,
        attempts:capture?.attempts??[], status:result.status, reason:result.reason,
        text_sha256:result.text?sha(result.text):null, text:result.text,
      });
    }
  }
  await seal(raw+"/reference-seal.json", {sealed_at:stamp(),entries});
  console.log("Sealed "+entries.length+" planned Google slots");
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

async function exportPacket() {
  const evidencePath = raw+"/evidence-seal.json";
  const referencePath = raw+"/reference-seal.json";
  const evidence = await read<{frozen_at:string; sha256:string; queries:Array<{prompt:string; sources:unknown[]}>}>(evidencePath);
  const ref = await read<{sealed_at:string; entries:Array<{
    prompt:string; run:number; text:string; status:Status; reason:string; text_sha256:string|null;
    request_sha256:string; captured_at:string|null;
  }> }>(referencePath);
  const businesses = await read<Business[]>(raw+"/businesses.json");
  const haiku = await optional<{requests:number; evidence_sha256:string}>(raw+"/haiku-collection.json");
  assert(haiku, "Generation must be sealed before exporting reference or simulation labels");
  const haikuStart = await read<{started_at:string; evidence_sha256:string}>(raw+"/haiku-started.json");
  assert.equal(sha(await readFile(raw+"/frozen.json")), evidence.sha256);
  assert.equal(haikuStart.evidence_sha256,evidence.sha256);
  assert.equal(haiku.evidence_sha256,evidence.sha256);
  assert(Date.parse(evidence.frozen_at)<=Date.parse(haikuStart.started_at));
  assert(Date.parse(ref.sealed_at)<=Date.parse(haikuStart.started_at));
  const observations = [];
  const slots = [];
  const usageRaw = await optionalLines(raw+"/haiku-attempts.jsonl");
  assert.equal(usageRaw.filter(attempt=>attempt.http_status!==undefined || attempt.disposition==="transport_error").length,haiku.requests);
  for (const p of prompts) {
    const sourceCount = evidence.queries.find(q=>q.prompt===p.id)!.sources.length;
    const path = raw+"/haiku/"+p.id+".json";
    const rows = await optional<AnswerRecord[]>(path);
    const rowFileHash = rows ? sha(await readFile(path)) : null;
    for (const run of [0,1,2]) {
      const row = rows?.[run];
      if (row) {
        assert.equal(row.prompt,p.id);
        assert.equal(row.run,run);
        assert(Date.parse(row.created_at)>=Date.parse(evidence.frozen_at));
      }
      const {text:googleText,...google} = ref.entries.find(e=>e.prompt===p.id&&e.run===run)!;
      assert.equal(google.text_sha256, googleText?sha(googleText):null);
      const h = haikuResult(row,sourceCount>0);
      const labels = (status:Status,text:string) => ({status,mentions:status==="ok"?findMentions(text,businesses):[]});
      observations.push({prompt:p.id,run,google:labels(google.status,googleText),haiku:labels(h.status,h.text)});
      slots.push({prompt:p.id,run,intent:p.id.split(".")[1], source_count:sourceCount,
        google,haiku:{status:h.status,reason:h.reason,captured_at:row?.created_at??null,
          text_sha256:h.text?sha(h.text):null, row_file_sha256:rowFileHash,
          attempts:usageRaw.filter(a=>a.prompt===p.id&&a.run===run).map(({prompt:_p,run:_r,request_id,...a})=>({
            ...a,request_id_sha256: typeof request_id==="string"?sha(request_id):null,
          })),
        },
      });
    }
  }
  assert.equal(new Set(slots.map(r=>r.prompt+":"+r.run)).size,90);
  assert.equal(new Set(ref.entries.map(r=>r.prompt+":"+r.run)).size,90);
  assert.equal(new Set(ref.entries.map(r=>r.request_sha256)).size,90);
  const googleDistinct = Object.fromEntries(prompts.map(p=>[
    p.id,new Set(ref.entries.filter(e=>e.prompt===p.id&&e.status==="ok").map(e=>e.text_sha256)).size,
  ]));
  const totals = {google: hist(observations.map(r=>r.google.status)),haiku:hist(observations.map(r=>r.haiku.status))};
  const usage = new Map<string, number>();
  for (const attempt of usageRaw) {
    for (const [key, count] of Object.entries(attempt.usage ?? {})) {
      if (typeof count === "number") usage.set(key,(usage.get(key)??0)+count);
    }
  }
  const transport = Object.fromEntries(await Promise.all(["ordinary","reference","pages"].map(async kind=>
    [kind,await optional(raw+"/"+kind+"-collection.json")??null])));
  const balance = await optional<{currency:string; before:{spent:number; asOf:string};
    after:{spent:number; asOf:string; exhausted:boolean}; scope:string}>(raw+"/string-balance.json");
  const manifest = {
    precollection_commit:"2c54ac3ff6b45b79e5732f3ab5bace5e80c2b2e8", settings:where,
    prompts_sha256:sha(await readFile(packet+"/prompts.json")), protocol_sha256:sha(await readFile(packet+"/protocol.md")),
    registry_sha256:sha(await readFile(raw+"/businesses.json")), registry_count:businesses.length,
    reference_sealed_at:ref.sealed_at, reference_seal_sha256:sha(await readFile(referencePath)),
    haiku_started_at:haikuStart.started_at, evidence_seal_sha256:sha(await readFile(evidencePath)),
    observations_sha256:sha(json(observations)), google_distinct_visible_texts_per_prompt:googleDistinct,
    caches:{ordinary:"ordinary/",ranked_publisher:"pages/ keyed by canonical destination SHA-256",
      reference:"reference/ keyed by prompt/run with separate String calls",
      generation:"haiku-generator/ isolated and keyed by simulator request"},
    retrieval:{search:"signed-in String ordinary web search", publisher:"signed-in String Markdown fetch",
      redirect_resolution:"Surfaced's signed String link resolver reads the redirect destination without following it",
      diagnostic_fetches: [{target_class:"String signed-link service", destination_status:404, included_in_evidence:false}],
      publisher_eligibility:"Ranked public destinations excluding Google surfaces and social or video platforms",
      caps:{organic_results:8,local_cards:3,publishers:3,publisher_excerpt_characters:2500}},
    labeling:{reference:"visible AI Mode text blocks in reading order, with a plain/Markdown text fallback if no blocks are supplied",
      matcher:"Unchanged Surfaced findMentions on visible text in both arms; measures mentions independently of sentiment",
      exclusions:["source metadata","URL destinations","stand-alone cards","AI Overview"]},
    string_balance:balance?{currency:balance.currency, account_spend_change:Number((balance.after.spent-balance.before.spent).toFixed(6)),
      as_of:[balance.before.asOf,balance.after.asOf], exhausted:balance.after.exhausted, scope:balance.scope}:null,
    transport, totals, haiku:{...haiku,usage:Object.fromEntries(usage)}, evidence, slots,
  };
  for (const [file, value] of [["collection-manifest.json",manifest],["observations.json",observations]] as const) {
    const staged = raw+"/"+file+".tmp";
    await writeFile(staged,json(value));
    await rename(staged,packet+"/"+file);
  }
  console.log(JSON.stringify(totals));
}

function hist(values: string[]) {
  return Object.fromEntries([...new Set(values)].map(value=>[value,values.filter(v=>v===value).length]));
}

async function optionalLines(path: string): Promise<Array<Record<string,unknown>>> {
  try {
    return (await readFile(path,"utf8")).trim().split("\n").filter(Boolean)
      .map(line=>JSON.parse(line)).filter(item=>item.phase==="finished");
  } catch(error) {
    if ((error as NodeJS.ErrnoException).code!=="ENOENT") throw error;
    return [];
  }
}
if (process.argv[2]==="seal-reference") await sealReference();
if (process.argv[2]==="export") await exportPacket();
if (process.argv[2]==="check-extractor") {
  const list: Business[] = [{id:"b",name:"Pastis",aliases:[],domains:[]}];
  assert.deepEqual(findMentions(visible("Skip Pastis for this dinner."),list),["b"]);
  assert.deepEqual(findMentions(visible("For the [menu](https://pastisnyc.com) see here."),list),[]);
  assert.deepEqual(findMentions(visible("Try [Pastis](https://example.com) [1]."),list),["b"]);
  assert.equal(render({text:"Pastis card",blocks:[{type:"place",text:"Pastis"}]}),"");
  assert.equal(googleClass(null,"no_surface").status,"no_answer");
  assert.equal(googleClass({declined:true,text:"Try Pastis"},"ok").status,"no_answer");
  console.log("Visible prose, mention matching, missing surfaces and citation checks passed");
}

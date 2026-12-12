import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { stripHighlights } from "../../../src/engines/string.js";
import { findMentions } from "../../../src/scoring/match.js";
import type { Business } from "../../../src/shared/types.js";

type Block = {type:string; text?:string; items?:string[]|null; header?:string[]|null; rows?:Array<string[]|null>|null};
type Google = {declined?:boolean; text?:string; markdown?:string; blocks?:Block[]|null};

// Same extraction as the discovery validation's blind Google labels.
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

const packet = "cache/real/pastis-repeat-forecast";
const raw = "cache/raw/pastis-repeat-forecast";
const sha = (input: string | Buffer) => createHash("sha256").update(input).digest("hex");
const get = async (file: string) => JSON.parse(await readFile(file, "utf8"));
const locked = await get(packet + "/locked.json");
const excluded = new Set(["pastis_and_serafina_meatpacking", "rh_rooftop_restaurant_and_the_champagne_and_caviar_bar"]);
const businesses = ((await get("cache/exports/pastis/businesses.json")) as Business[]).filter(b => !excluded.has(b.id));
assert.equal(sha(JSON.stringify(businesses, null, 2) + "\n"), locked.registry_sha256);
if (process.argv[2] === "--check-registry") process.exit(0);

const seal = await get(raw + "/seal.json");
const summary = await get(raw + "/summary.json");
const history = await get(packet + "/history.json");
const committedAt = execFileSync("git", ["show", "-s", "--format=%cI", seal.commit], {encoding:"utf8"}).trim();
const sealingTime = Date.parse(seal.sealed_at);
assert(Date.parse(committedAt) <= sealingTime);
for (const name of ["forecast.py", "locked.json", "history.json", "protocol.md", "packet.py", "score.py", "labels.ts", "collect.py"]) {
  const path = packet + "/" + name;
  assert.deepEqual(await readFile(path), execFileSync("git", ["show", seal.commit + ":" + path]));
}
assert.equal(sha(await readFile(packet + "/locked.json")), seal.locked_sha256);
assert.equal(sha(await readFile(packet + "/history.json")), locked.history_sha256);

type Historical = {cohort:string; runs:{captured_at:string; text_sha256:string}[]};
const historical = Object.values(history.questions) as Historical[];
const historicalTimes = historical.flatMap(q => q.runs.map(r => Date.parse(r.captured_at)));
assert(historicalTimes.every(t => t < sealingTime));
const previousHashes = new Set(historical.flatMap(q => q.runs.map(r => r.text_sha256)));
const archiveWindows = Object.fromEntries([...new Set(historical.map(q => q.cohort))].map(cohort => {
  const dates = historical.filter(q => q.cohort === cohort).flatMap(q => q.runs.map(r => Date.parse(r.captured_at)));
  return [cohort, [Math.min(...dates), Math.max(...dates)].map(ms => new Date(ms).toISOString())];
}));

const expectedPanel = new Set<string>(locked.panel);
const directory = await readdir(raw);
const attemptFiles = new Set(directory.filter(n => /\.attempt-[12]\.json$/.test(n)));
const transportIds = new Set<string>();
const proseHashes = new Map<string,string[]>();
const fullTextHashes = new Map<string,string[]>();
const priorHashMatches = [];
let attempts = 0;
let retries = 0;
let scorable = 0;
const slots = [];
function recordHash(map: Map<string,string[]>, hash: string | null, slot: string) {
  if (hash) map.set(hash, [...(map.get(hash) ?? []), slot]);
}

for (const [prompt, q] of Object.entries(locked.questions) as [string, {text:string}][]) {
  for (let run = 0; run < 3; run++) {
    const key = prompt + "-" + run;
    const receipts = [];
    let status: string | undefined;
    let answer: Google | null = null;
    for (const attempt of [1, 2]) {
      const file = key + ".attempt-" + attempt + ".json";
      if (!attemptFiles.delete(file)) break;
      assert(attempt === 1 || status === "error" && receipts[0]!.transport_status === "transient");
      const bytes = await readFile(raw + "/" + file);
      const r = JSON.parse(bytes.toString("utf8"));
      const identity = r.envelope ? sha(r.thread_sha256 + ":" + r.envelope.id) : null;
      if (identity) {
        assert(Number.isInteger(r.envelope.id) && !transportIds.has(identity));
        transportIds.add(identity);
      }
      assert.deepEqual(r.args, {...locked.settings, query:q.text, aiMode:true});
      assert(Date.parse(r.started_at) >= sealingTime && Date.parse(r.captured_at) >= Date.parse(r.started_at));
      const body = r.envelope?.result?.structuredContent;
      status = r.status === "ok" ? "ok" : "error";
      if (status === "ok") assert(body && !r.envelope.result.isError && identity);
      answer = status === "ok" ? body.aiMode ?? null : null;
      receipts.push({receipt_sha256:sha(bytes), transport_identity_sha256:identity, transport_status:r.status,
                     started_at:r.started_at, captured_at:r.captured_at});
      attempts++;
      retries += Number(attempt === 2);
    }
    const classified = googleClass(answer, status);
    const textHash = classified.text ? sha(classified.text) : null;
    const fullTextHash = answer?.text ? sha(answer.text) : null;
    if (classified.status === "ok") scorable++;
    recordHash(proseHashes, textHash, key);
    recordHash(fullTextHashes, fullTextHash, key);
    if ((textHash && previousHashes.has(textHash)) || (fullTextHash && previousHashes.has(fullTextHash))) priorHashMatches.push(key);
    slots.push({prompt, run, status:classified.status, reason:classified.reason,
                mentions:classified.status === "ok" ? findMentions(classified.text, businesses).filter(id => expectedPanel.has(id)) : [],
                visible_text_sha256:textHash, full_text_sha256:fullTextHash, attempts:receipts});
  }
}
assert.equal(attemptFiles.size, 0);
assert.equal(attempts, summary.attempts);
assert.equal(retries, summary.retries);
assert(attempts <= 84 && retries <= 6 && scorable <= transportIds.size);
const balances = [];
for (let i = 0; i < summary.balance_reads; i++) {
  const bytes = await readFile(raw + "/balance-" + i + ".json");
  const reply = JSON.parse(bytes.toString("utf8"));
  const data = reply.result?.structuredContent;
  balances.push({sha256:sha(bytes), as_of:data?.asOf ?? null});
}
const duplicates = (hashes: Map<string,string[]>) => [...hashes.values()].filter(group => group.length > 1);
const referenceAttempts = slots.flatMap(s => s.attempts);
const dateRange = (values: string[]) => values.length ? [values[0], values[values.length-1]] : null;
const started = referenceAttempts.map(a => a.started_at).sort();
const captured = referenceAttempts.map(a => a.captured_at).sort();
const receipt = {seal, committed_at:committedAt, settings:locked.settings, prior_capture_utc:archiveWindows,
                 reference_started_utc:dateRange(started), reference_captured_utc:dateRange(captured),
                 summary, balances, unique_transport_ids:transportIds.size, scorable_google:scorable,
                 visible_text_duplicates:duplicates(proseHashes), full_text_duplicates:duplicates(fullTextHashes),
                 matching_historical_text_hashes:priorHashMatches, slots};
process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");

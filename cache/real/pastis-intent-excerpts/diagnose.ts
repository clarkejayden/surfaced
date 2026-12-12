import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { findMentions } from "../../../src/scoring/match.js";
import { seededShuffle } from "../../../src/simulator/simulate.js";
import type { AnswerRecord, Business, Snapshot, SnapshotSet } from "../../../src/shared/types.js";
import { haikuResult, visible } from "../pastis-fresh-validation/visibility.js";
import { publisherProse } from "./excerpt.js";
import { archivedInputs, bodyFor, checked, json, options, output, packet, prior, prompts, read, sha } from "./inputs.js";

type Status = "ok" | "no_answer" | "error" | "missing";
type Label = { status: Status; mentions: string[] };
type Historic = { prompt: string; run: number; haiku: Label; google: Label };
interface SourceReceipt {
  id: string; channel: string; baseline_sha256: string; candidate_sha256: string;
  page_key?: string; full_body_sha256?: string; baseline_chars?: number; candidate_chars?: number;
}
interface SourceManifest {
  candidate_sha256: string;
  queries: { prompt: string; sources: SourceReceipt[] }[];
}
interface Attempt {
  phase: string; prompt: string; run: number; attempt: number; status?: number; request_sha256?: string;
  response_sha256?: string; disposition?: string; request_id?: string | null; message_id?: string; model?: string;
}
interface Reply {
  model: string; stop_reason: string; content: { type: string; text?: string }[];
}
type Recommendation = { name: string; citation: string };
const { archive, manifest, evidence, baseline } = await archivedInputs();
const receipt = await read<SourceManifest>(output + "/source-manifest.json");
const candidate = await checked<SnapshotSet>(output + "/candidate.json", receipt.candidate_sha256);
const businesses = await checked<Business[]>(archive + "/businesses.json", manifest.registry_sha256);
const ids = await read<string[]>(packet + "/../pastis-replication/panel-ids.json");
assert(ids.length === 11 && new Set(ids).size === 11 && ids.every(id => businesses.some(b => b.id === id)));
const panel = businesses.filter(b => ids.includes(b.id));
const reference = await checked<Historic[]>(prior + "/observations.json", manifest.observations_sha256);
assert.equal(reference.length, 90);
function panelMatches(text: string) { return findMentions(text, panel); }
function unique(rows: string[][]) { return [...new Set(rows.flat())].sort(); }
async function optional<T>(path: string) {
  return read<T>(path).catch(error => { if (error.code !== "ENOENT") throw error; });
}

const coverage = [];
for (const { prompt, sources } of receipt.queries) {
  const samples: Record<string, string[]>[] = [];
  for (const entry of sources) {
    const before = baseline.snapshots[entry.id]!;
    const after = candidate.snapshots[entry.id]!;
    assert.equal(sha(before.markdown), entry.baseline_sha256);
    assert.equal(sha(after.markdown), entry.candidate_sha256);
    const old = before.retrieval?.channel === "organic" ? before.retrieval.page?.markdown ?? "" : "";
    const next = after.retrieval?.channel === "organic" ? after.retrieval.page?.markdown ?? "" : "";
    const pageReceipt = evidence.pages.find(p => p.key === entry.page_key);
    const full = pageReceipt ? await bodyFor(archive, pageReceipt, before.url) : "";
    assert((full ? sha(full) : null) === (entry.full_body_sha256 ?? null));
    const prose = (value: string) => unique(publisherProse(value).map(p => panelMatches(p.text)));
    samples.push({
      baseline: panelMatches(before.markdown), candidate: panelMatches(after.markdown),
      inherited_search: panelMatches(before.retrieval?.channel === "organic" ? before.retrieval.snippet : before.markdown),
      baseline_publisher: prose(old), candidate_publisher: prose(next), full_publisher: prose(full),
      full_text: panelMatches(visible(full)),
    });
  }
  const matches = Object.fromEntries(Object.keys(samples[0]!).map(k =>
    [k, unique(samples.map(s => s[k]!))]));
  coverage.push({ prompt, ...matches });
}

function indexed(markdown: string) {
  const blocks = markdown.split(/(^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$)/gm);
  return blocks.flatMap((block, i) => i % 2 ? [block] : block.split(/\r?\n/))
    .map(text => text.trim()).filter(Boolean);
}

function citedProse(snapshot: Snapshot, passage: number, name: string) {
  const page = snapshot.retrieval?.channel === "organic" ? snapshot.retrieval.page?.markdown : undefined;
  if (!page) return [];
  const prefix = snapshot.markdown.slice(0, -page.length);
  const snippetPassages = indexed(prefix).length;
  const exact = indexed(snapshot.markdown)[passage - 1];
  if (passage <= snippetPassages || !exact) return [];
  const named = new Set(panelMatches(visible(name)));
  const lines = page.split(/\r?\n/);
  return unique(publisherProse(page)
    .filter(p => lines[p.line - 1]?.trim() === exact)
    .map(p => panelMatches(p.text).filter(id => named.has(id))));
}

function audit(p: string, run: number, row: AnswerRecord, set: SnapshotSet, reply: Reply) {
  const text = reply.content.filter(block => block.type === "text").map(block => block.text).join("");
  const { recommendations }: { recommendations: Recommendation[] } = JSON.parse(text);
  const seed = Buffer.from(sha(JSON.stringify([options.seed, p, run])), "hex").readUInt32BE();
  const pages = seededShuffle(set.context[p]!, seed).map(id => set.snapshots[id]!);
  const explicit = [];
  const grounded = [];
  const rendered = [];
  for (const { name, citation } of recommendations) {
    const key = /^s(\d+)p(\d+)$/.exec(citation);
    assert(key);
    const snapshot = pages[Number(key[1]) - 1]!;
    const position = Number(key[2]);
    const exact = indexed(snapshot.markdown)[position - 1]!;
    assert(exact);
    const start = Math.max(0, exact.toLowerCase().indexOf(name.toLowerCase()) - 50);
    const fold = (s: string) => s.replace(/\s+/g, " ").trim();
    const href = row.cited_urls.indexOf(snapshot.url);
    assert(href >= 0);
    rendered.push(fold(name) + " — “" + fold(exact.slice(start, start + 240)) + "” [" + (href + 1) + "]");
    explicit.push(panelMatches(visible(name)));
    grounded.push(citedProse(snapshot, position, name));
  }
  assert(rendered.join("\n") === row.raw_text, "Citation mappings do not reproduce the archived answer");
  return { explicit: unique(explicit), grounded: unique(grounded) };
}

const collection = await optional<{ requests: number; retries: number; stop: string | null; candidate_sha256: string }>(
  output + "/collection.json");
const oldManifest = await read<{ slots: Array<{ prompt: string; run: number; haiku: {
  row_file_sha256: string; attempts: Array<{ attempt: number; response_sha256?: string }>;
} }> }>(prior + "/collection-manifest.json");
const attemptLog: Attempt[] = collection ? (await readFile(output + "/attempts.jsonl", "utf8"))
  .trim().split("\n").map(line => JSON.parse(line)) : [];
const finished = attemptLog.filter(a => a.phase === "finished");
if (collection) {
  assert.equal(collection.candidate_sha256, receipt.candidate_sha256);
  assert(finished.length === collection.requests && attemptLog.length === 2 * collection.requests);
  assert(collection.requests <= 90 + collection.retries && collection.retries <= 10);
}
const observations = [];
const attempts = [];
for (const p of prompts) {
  const baselinePath = archive + "/haiku/" + p.id + ".json";
  const baselineRows = await read<AnswerRecord[]>(baselinePath);
  const baselineHash = sha(await readFile(baselinePath));
  const candidateRows = collection ? await optional<AnswerRecord[]>(output + "/answers/" + p.id + ".json") : undefined;
  for (let run = 0; run < options.orders; run++) {
    const old = reference.find(r => r.prompt === p.id && r.run === run)!;
    const oldSlot = oldManifest.slots.find(s => s.prompt === p.id && s.run === run)!;
    assert(baselineHash === oldSlot.haiku.row_file_sha256);
    const h = haikuResult(baselineRows[run], !!baseline.context[p.id]?.length);
    assert.deepEqual({ status: h.status, mentions: h.status === "ok" ? findMentions(h.text, businesses) : [] }, old.haiku);
    const row = candidateRows?.[run];
    if (row) assert(row.prompt === p.id && row.run === run);
    const c = haikuResult(row, !!candidate.context[p.id]?.length);
    let baselineAudit = { explicit: [] as string[], grounded: [] as string[] };
    let candidateAudit = { explicit: [] as string[], grounded: [] as string[] };
    if (h.status === "ok") {
      const response = oldSlot.haiku.attempts.find(a => a.response_sha256)!;
      const reply = await checked<Reply>(archive + "/haiku-provider/" + p.id + "-" + run + "-" + response.attempt + ".json",
        response.response_sha256!);
      baselineAudit = audit(p.id, run, baselineRows[run]!, baseline, reply);
    }
    const slotAttempts = finished.filter(a => a.prompt === p.id && a.run === run);
    for (const attempt of slotAttempts) {
      if (!attempt.response_sha256) continue;
      const capture = await read<{ response_body: string; request_id?: string; message_id?: string }>(
        output + "/responses/" + p.id + "-" + run + "-" + attempt.attempt + ".json");
      assert.equal(sha(capture.response_body), attempt.response_sha256);
      assert.equal(capture.request_id, attempt.request_id);
      assert.equal(capture.message_id, attempt.message_id);
      if (c.status === "ok" && attempt.disposition === "returned") {
        assert.equal(attempt.status, 200);
        assert(attempt.request_id && attempt.message_id);
        candidateAudit = audit(p.id, run, row!, candidate, JSON.parse(capture.response_body));
      }
    }
    const onlyPanel = (arm: Label) => ({ status: arm.status, mentions: arm.mentions.filter(id => ids.includes(id)) });
    const candidateMentions = c.status === "ok" ? panelMatches(c.text) : [];
    if (c.status === "ok") assert(candidateAudit.explicit.every(id => candidateMentions.includes(id)));
    observations.push({ prompt: p.id, run, google: onlyPanel(old.google), baseline: onlyPanel(old.haiku),
      candidate: { status: c.status, mentions: candidateMentions }, baseline_audit: baselineAudit,
      candidate_audit: candidateAudit, baseline_reason: h.reason, candidate_reason: c.reason });
    attempts.push({ prompt: p.id, run, attempts: slotAttempts.map(({ request_sha256, response_sha256,
      request_id, message_id, status, model, disposition }) => ({
      request_sha256, response_sha256, request_id_sha256: request_id ? sha(request_id) : null,
      message_id_sha256: message_id ? sha(message_id) : null, status, model, disposition,
    })) });
  }
}
const exported = { source_manifest_sha256: sha(json(receipt)), sources: coverage, observations,
  provider: { collection: collection ?? null, attempts } };
const file = packet + "/diagnostics.json";
if (process.argv[2] === "verify") {
  assert.equal(await readFile(file, "utf8"), json(exported));
  assert.deepEqual(await read(packet + "/source-manifest.json"), receipt);
} else {
  assert.equal(process.argv[2], "export");
  await writeFile(file, json(exported));
  await writeFile(packet + "/source-manifest.json", json(receipt));
}
console.log("Verified source and output labels for", observations.length, "scheduled slots");

/** Project the private freeze and model bodies to citation, identity and hash receipts. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnswerRecord, Business, EngineId, Prompt, Snapshot, SnapshotSet } from "../../src/shared/types.js";
import { findMentions, urlBelongsTo } from "../../src/scoring/match.js";
import { QUAD } from "../../src/shared/quad.js";
import { recommendationLabels, recommendedBusinesses } from "../../src/simulator/recommendations.js";
import { seededShuffle } from "../../src/simulator/simulate.js";

const oldWork = process.argv[2];
assert(oldWork, "Pass the PR #54 private live-log directory");
const work = "cache/raw/organic-quad";
const packet = "docs/quad-organic";
const audit = "cache/exports/quad";
const oldRef = "2204a5020f6538bd22c017a9135e354bda462c61";
const read = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8"));
const write = (file: string, value: unknown) => writeFileSync(join(packet, file), JSON.stringify(value, null, 2) + "\n");
const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const hash = (v: unknown) => sha(JSON.stringify(v));
const filehash = (p: string) => sha(readFileSync(p));
const old = JSON.parse(execFileSync("git", ["show", oldRef + ":" + audit + "/2a/baseline-run/matched-runs.json"], {encoding:"utf8"}));
const registries = read<Business[]>(audit + "/businesses.json");
assert.deepEqual(registries.find(b => b.id === QUAD.id), QUAD);
const promptGrid = read<Prompt[]>(audit + "/prompts.json");
const real = read<AnswerRecord[]>(audit + "/real.json");
const fixed = read<SnapshotSet>(work + "/frozen.json");
const captures = read<any>(work + "/captures.json");
const homes = new Set(read<{pages: {url:string}[]}>(packet + "/prepare.json").pages.map(p => p.url));
const comparablePanel = read<Record<string, string[]>>(packet + "/competitors.json");
const panel = Object.entries(comparablePanel).map(([id, aliases]) => ({ ...registries.find(b => b.id === id)!, aliases }));
const stable = (text: string) => findMentions(text, panel);
const key = (r: Pick<AnswerRecord, "prompt" | "run" | "engine">) => JSON.stringify([r.prompt, r.run, r.engine]);
const index = <T extends Pick<AnswerRecord, "prompt" | "run" | "engine">>(records: T[]) =>
  new Map(records.map(r => [key(r), r]));
const base = index(real);
const historic = index<any>(old);
const literal = (s: string) => /\bquad\b|joinquad|join-quad/i.test(s);
const publicUrl = (s: string) => {
  const url = new URL(s);
  assert(!url.username && !url.password && url.hostname !== "request.usestring.ai");
  if (Array.from(url.searchParams.keys()).some(k => /token|session|signature|credential|^(key|code|sig|expires|x-amz-.*)$/i.test(k))) url.search = "";
  return url.href;
};
const observations = captures.slots.map((c: any) => {
  const slot = fixed.organic!.slots[c.prompt]![c.run]!;
  assert.equal(slot.observation, c.observation);
  const sources = fixed.context[slot.observation]!.map(id => {
    const p = fixed.snapshots[id]!, ret = p.retrieval!;
    assert.equal(p.observation, slot.observation);
    const page = ret.channel === "organic" ? ret.page : undefined;
    const row = ret.channel === "organic" ? c.results[ret.rank - 1] : undefined;
    return { id, url: publicUrl(p.url), url_sha256: sha(p.url), channel: ret.channel, rank: ret.rank,
      source_chars: p.markdown.length, text_sha256: sha(p.markdown), page_chars: page?.markdown.length ?? 0,
      page_status: page ? "ok" : row?.page_status ?? "snippet_only",
      login_form_in_excerpt: !!page && /log in to continue/i.test(page.markdown) && /password/i.test(page.markdown),
      own_domain: urlBelongsTo(p.url, QUAD), exact_home: homes.has(p.url),
      quad_literal: literal(p.markdown), quad_context: findMentions(p.markdown, [QUAD]).includes(QUAD.id),
      competitor_text: stable(p.markdown) };
  });
  const usable = ["ok", "partial"].includes(slot.status);
  const flag = (present: boolean) => present ? true : slot.status === "ok" ? false : null;
  return { prompt: c.prompt, run: c.run, observation: c.observation, query: c.query, status: slot.status,
    fetched_at: c.fetched_at ?? null, capture_sha256: hash(c), ranked_candidates: c.results?.length ?? null,
    unresolved_ranks: c.results?.flatMap((r:any,i:number) => !r.url ? [i+1] : []) ?? null,
    unresolved_cards: c.places?.filter((p:any) => !p.mapsUrl && !p.url).length ?? null,
    own_domain: flag(sources.some(s => s.own_domain)), exact_home: flag(sources.some(s => s.exact_home)),
    editable_home: usable ? sources.some(s => s.exact_home && s.page_status === "ok") : null,
    external_quad_literal: usable ? sources.some(s => !s.own_domain && s.quad_literal) : null,
    external_quad_context: usable ? sources.some(s => !s.own_domain && s.quad_context) : null,
    ranked_destinations_sha256: hash(sources.map(s=>[s.channel,s.rank,s.url_sha256])),
    ranked_evidence_sha256: hash(sources.map(s=>[s.channel,s.rank,s.url_sha256,s.text_sha256])), sources };
});
assert.equal(observations.length, 150);
write("observations.json", observations);
const observe = new Map(observations.map((o:any) => [o.observation, o]));

function project(row: AnswerRecord, pages: Snapshot[]) {
  const choices = recommendationLabels(row.raw_text, row.cited_urls).map(({name, url, excerpt}) => {
    const cited = pages.find(p => p.url === url && p.markdown.replace(/\s+/g, " ").includes(excerpt));
    assert(cited, "Chosen source and excerpt must occur in this slot's ordered input");
    const target = recommendedBusinesses(name, url, cited.markdown, [QUAD]).length > 0;
    return { name, source_id: cited.id, target, owner_citation: urlBelongsTo(url, QUAD) };
  });
  return { status: row.status, ...(row.error && { error: row.error }), answer_sha256: hash(row),
    recommended: row.status === "ok" ? choices.some(c => c.target) : null,
    text_match: row.status === "ok" ? findMentions(row.raw_text, [QUAD]).length > 0 : null,
    cited_owner: row.status === "ok" ? row.cited_urls.some(u => urlBelongsTo(u, QUAD)) : null,
    competitor_text: stable(row.raw_text), choices };
}
const runs = [];
for (const engine of ["google_ai_mode", "chatgpt"] as EngineId[]) {
  const frozen = read<SnapshotSet>(audit + "/2a/frozen-" + engine + ".json");
  const before = index<AnswerRecord>(readFileSync(join(oldWork, engine + ".live.rows.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l)));
  const after = index(read<AnswerRecord[]>(join(work, engine + ".rows.json")));
  assert(before.size === 150 && after.size === 150);
  for (const prompt of promptGrid) for (let run = 0; run < 3; run++) {
    const k = key({ engine, prompt: prompt.id, run });
    const previous = historic.get(k), reference = base.get(k)!, b = before.get(k)!, a = after.get(k)!;
    assert.equal(previous.real.status, reference.status);
    assert.deepEqual(previous.simulated.tracked_ids_in_order, b.businesses_mentioned_in_order);
    assert.equal(previous.simulated.created_at, b.created_at);
    const orderSeed = parseInt(hash([19,prompt.id,run]).slice(0,8),16);
    const observation = fixed.organic!.slots[prompt.id]![run]!.observation;
    const o = observe.get(observation) as typeof observations[number];
    const order = seededShuffle(fixed.context[observation]!, orderSeed);
    const forced = project(b, previous.ordered_input_ids.map((id:string) => frozen.snapshots[id]));
    const ordinary = project(a, order.map(id => fixed.snapshots[id]!));
    assert.equal(ordinary.recommended === true, a.businesses_mentioned_in_order.includes(QUAD.id));
    const wire = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const prefix = join(work, engine, orderSeed + "-" + attempt);
      if (!existsSync(prefix + ".request")) continue;
      const req = read<any>(prefix + ".request");
      const input = JSON.parse(engine === "chatgpt" ? req.input.replace(/^JSON input:\n/,"") : req.messages[0].content);
      assert.equal(input.query, prompt.text);
      assert.deepEqual(input.sources.map((s:any) => s.url), order.map(id=>fixed.snapshots[id]!.url));
      const response = existsSync(prefix + ".response") ? read<any>(prefix + ".response") : undefined;
      wire.push({ attempt, request_sha256: filehash(prefix+".request"), response_sha256: response ? filehash(prefix+".response") : null,
        model: response?.model ?? null, usage: response?.usage ? { input: response.usage.input_tokens, output: response.usage.output_tokens,
          cache_read: response.usage.cache_read_input_tokens ?? 0, cache_creation: response.usage.cache_creation_input_tokens ?? 0 } : null });
    }
    runs.push({ prompt: prompt.id, engine, run, split: prompt.split, intent: prompt.intent, observation,
      retrieval: o.status, exact_home: o.exact_home, own_domain: o.own_domain, external_quad_context: o.external_quad_context,
      seed: orderSeed, ordered_input_ids: order,
      real: { status: reference.status, named: reference.businesses_mentioned_in_order.includes("quad"),
        competitor_text: stable(reference.raw_text), cited_owner: reference.cited_urls.some(u => urlBelongsTo(u, QUAD)),
        citation_count: reference.cited_urls.length, audit_row_sha256: hash(reference) },
      forced, ordinary, wire });
  }
}
assert.equal(runs.length, 300);
write("runs.json", runs);
write("private-hashes.json", Object.fromEntries(["captures.json","frozen.json","chatgpt.rows.json","google_ai_mode.rows.json"].map(f=>[f,filehash(join(work,f))])));

/** Recompute the public report offline. The private collection step also verifies evidence passages. */
import { recommendedBusinesses } from "../../src/simulator/recommendations.ts";
import { findMentions } from "../../src/scoring/match.ts";
import { seededShuffle } from "../../src/simulator/simulate.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const packet = "docs/quad-organic/";
const audit = "cache/exports/quad/";
const sha = s => createHash("sha256").update(s).digest("hex");
const digest = value => sha(JSON.stringify(value));
const read = path => JSON.parse(readFileSync(path, "utf8"));
const runs = read(packet + "runs.json"), observations = read(packet + "observations.json");
const plan = read(packet + "capture.json"), prompts = read(audit + "prompts.json"), real = read(audit + "real.json");
const competitors = Object.keys(read(packet + "competitors.json"));
const oldRef = "2204a5020f6538bd22c017a9135e354bda462c61";
const old = JSON.parse(execFileSync("git", ["show", oldRef + ":" + audit + "2a/baseline-run/matched-runs.json"]));
const key = r => JSON.stringify([r.prompt, r.engine, r.run]);
const unique = (rows, get) => {
  const map = new Map(rows.map(r => [get(r), r]));
  assert.equal(map.size, rows.length, "duplicate key");
  return map;
};
const auditRows = unique(real, key), oldRows = unique(old, key);
const grid = unique(prompts, r=>r.id), byObservation = unique(observations, r=>r.observation);
const byKey = unique(runs,key);
assert.equal(byKey.size,300);
assert.equal(byObservation.size,150);
assert.deepEqual([...byKey.keys()].sort(), [...auditRows.keys()].sort());
assert.deepEqual([...byKey.keys()].sort(), [...oldRows.keys()].sort());
const receipt = v => v === null || /^[a-f0-9]{64}$/.test(v);
const quad = read(audit+"businesses.json").find(b=>b.id==="quad");
const raw = read(audit+"raw.json");
assert.equal(raw.length,300);
assert.equal(raw.filter(r=>findMentions(r.answer_text,[quad]).length).length,0);
assert.equal(raw.filter(r=>/\bquad\b|joinquad|join-quad/i.test(JSON.stringify(r.place_cards))).length,0);
const fixedSets = Object.fromEntries(["chatgpt","google_ai_mode"].map(e=>[e,read(audit + "2a/frozen-" + e + ".json")]));
for (const r of runs) {
  const p = grid.get(r.prompt), o = byObservation.get(r.observation), a = auditRows.get(key(r)), b = oldRows.get(key(r));
  assert(p && o && a && b);
  assert.equal(o.query,p.text);
  assert.equal(r.split,p.split);
  assert.equal(r.intent,p.intent);
  assert.equal(o.observation,digest([plan.cache.batch,p.id,p.text,plan.where,r.run]));
  assert.equal(r.retrieval,o.status);
  assert.equal(r.exact_home,o.exact_home);
  assert.equal(r.own_domain,o.own_domain);
  assert.equal(r.external_quad_context,o.external_quad_context);
  assert.equal(r.seed,parseInt(digest([19,p.id,r.run]).slice(0,8),16));
  assert.equal(r.real.audit_row_sha256,digest(a));
  assert.equal(r.real.named,a.businesses_mentioned_in_order.includes("quad"));
  assert.equal(r.real.status,a.status);
  assert.equal(r.real.citation_count,a.cited_urls.length);
  assert.equal(r.forced.status,b.simulated.status);
  assert.equal(r.forced.text_match,r.forced.status === "ok" ? b.simulated.target_named : null);
  assert.deepEqual(r.forced.competitor_text,b.simulated.stable_text_ids_in_order);
  assert.deepEqual(r.real.competitor_text,b.real.stable_text_ids_in_order);
  const sources = unique(o.sources,p=>p.id);
  assert.deepEqual(r.ordered_input_ids,seededShuffle([...sources.keys()],r.seed));
  assert.equal(o.ranked_destinations_sha256,digest(o.sources.map(s=>[s.channel,s.rank,s.url_sha256])));
  assert.equal(o.ranked_evidence_sha256,digest(o.sources.map(s=>[s.channel,s.rank,s.url_sha256,s.text_sha256])));
  for (const s of o.sources) {
    assert(receipt(s.text_sha256) && s.source_chars <= 3270 && s.page_chars <= 2500);
    assert(!s.url.includes("request.usestring.ai/"));
    if (sha(s.url) === s.url_sha256) assert.equal(s.id,digest([o.observation,s.channel,s.rank,s.url]));
  }
  assert.equal(o.exact_home, o.sources.some(s=>s.exact_home) || (o.status === "ok" ? false : null));
  for (const arm of ["forced","ordinary"]) {
    const sim = r[arm];
    assert.equal(sim.recommended, sim.status === "ok" ? sim.choices.some(c=>c.target) : null);
    for (const c of sim.choices) {
      const source = arm === "ordinary" ? sources.get(c.source_id) : fixedSets[r.engine].snapshots[c.source_id];
      assert(source);
      if (arm === "forced") assert(b.ordered_input_ids.includes(c.source_id));
      const evidence = arm === "ordinary" ? new Set(source.quad_context ? ["quad"] : []) : source.markdown;
      assert.equal(c.target,recommendedBusinesses(c.name,source.url,evidence,[quad]).includes("quad"));
    }
  }
  for (const w of r.wire) assert(receipt(w.request_sha256) && receipt(w.response_sha256));
}

const count = (rows, f) => rows.filter(f).length;
function frequencies(values) {
  const freq = {};
  for (const value of values) freq[value] = (freq[value] ?? 0) + 1;
  return freq;
}
function stats(rows) {
  const joint = rows.filter(r => r.real.status === "ok" && r.forced.status === "ok" && r.ordinary.status === "ok");
  const side = (key, label) => ({
    status: frequencies(rows.map(r => r[key].status)),
    positive: count(rows, r => r[key].status === "ok" && r[key][label]),
    scorable: count(rows,r=>r[key].status === "ok"),
    common_positive: count(joint, r => r[key][label]),
  });
  return { slots: rows.length, jointly_scorable: joint.length, real: side("real","named"),
    forced: side("forced","recommended"), ordinary: side("ordinary","recommended"),
    forced_text_match: count(rows,r=>r.forced.text_match), ordinary_text_match: count(rows,r=>r.ordinary.text_match),
    ordinary_external_recommendations: count(rows,r => r.ordinary.choices.some(c=>c.target && !c.owner_citation)),
    competitor_text_on_joint_slots: Object.fromEntries(competitors.map(id=>[id,
      Object.fromEntries(["real","forced","ordinary"].map(side=>[side,count(joint,r=>r[side].competitor_text.includes(id))]))])) };
}
const group = (rows, get, fn) => Object.fromEntries([...new Set(rows.map(get))].sort().map(k => [k,fn(rows.filter(r=>get(r)===k))]));
const variation = field => frequencies(prompts.map(p=>new Set(observations.filter(o=>o.prompt===p.id).map(o=>o[field])).size));
const sources = observations.flatMap(o=>o.sources);
const context = o => o.exact_home === true ? "exact_home" : o.exact_home === null ? "unknown_home" :
  o.own_domain ? "other_owner_path" : o.external_quad_context ? "third_party_only" : "neither";
const usage = rows => {
  const attempts = rows.flatMap(r=>r.wire), known = attempts.flatMap(w=>w.usage ? [w.usage] : []);
  return { attempts: attempts.length, reported: known.length, models: frequencies(attempts.map(w=>w.model ?? "unreported")),
    input: known.reduce((s,u)=>s+u.input+u.cache_read+u.cache_creation,0), output: known.reduce((s,u)=>s+u.output,0) };
};
const summary = {
  all: stats(runs), by_engine: group(runs,r=>r.engine,stats), by_split: group(runs,r=>r.split,stats),
  by_intent: group(runs,r=>r.intent,stats), by_engine_split: group(runs,r=>r.engine+"/"+r.split,stats),
  by_exposure: Object.fromEntries(["exact_home","other_owner_path","third_party_only","neither","unknown_home"].map(k =>
    [k, stats(runs.filter(r=>context(byObservation.get(r.observation)) === k))])) ,
  retrieval: { scheduled: observations.length, status: frequencies(observations.map(o=>o.status)),
    exact_home: frequencies(observations.map(o=>o.exact_home)), owner_domain: frequencies(observations.map(o=>o.own_domain)),
    external_literal: count(observations,o=>o.external_quad_literal), external_context: count(observations,o=>o.external_quad_context),
    source_slots: sources.length, destinations: new Set(sources.map(s=>s.url_sha256)).size,
    selected_per_observation: frequencies(observations.map(o=>o.sources.length)),
    candidate_organic: observations.reduce((n,o)=>n+(o.ranked_candidates??0),0), unresolved_ranks: observations.reduce((n,o)=>n+(o.unresolved_ranks?.length??0),0),
    channels: frequencies(sources.map(s=>s.channel)), page_status: frequencies(sources.map(s=>s.page_status)),
    unique_page_read_destinations: new Set(sources.filter(s=>s.page_status!=="snippet_only").map(s=>s.url_sha256)).size,
    distinct_ranked_orders_per_question: variation("ranked_destinations_sha256"),
    distinct_evidence_per_question: variation("ranked_evidence_sha256"),
    login_form_exposures: count(sources,s=>s.login_form_in_excerpt),
    distinct_destination_sets_per_question: frequencies(prompts.map(p=>new Set(observations.filter(o=>o.prompt===p.id)
      .map(o=>digest([...new Set(o.sources.map(s=>s.url_sha256))].sort()))).size)),
    competitor_evidence_observations: Object.fromEntries(competitors.map(id=>[id,count(observations,o=>o.sources.some(s=>s.competitor_text.includes(id)))])),
  }, providers: group(runs,r=>r.engine,usage),
};
if (process.argv[2] === "--write") writeFileSync(packet+"summary.json",JSON.stringify(summary,null,2)+"\n");
else assert.deepEqual(summary,read(packet+"summary.json"));
console.log(JSON.stringify({joined:runs.length,observations:observations.length,real:summary.all.real,forced:summary.all.forced,ordinary:summary.all.ordinary}));

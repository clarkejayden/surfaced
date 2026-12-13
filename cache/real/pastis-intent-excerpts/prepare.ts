import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { publisherProse, selectExcerpt } from "./excerpt.js";
import { archivedInputs, bodyFor, checked, json, output, packet, prompts, seal, sha } from "./inputs.js";

// Replay the #35 prefix extraction before the organic importer's final trim.
function archivedExcerpt(markdown: string) {
  const lines = markdown.split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !/^(?:!\[|\{\s*"@context"|skip to|accept all|manage cookies|javascript is disabled)/i.test(s))
    .map(s => s.replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim())
    .filter(s => s.length >= 3 && s.length < 1700);
  return [...new Set(lines)].join("\n").slice(0, 2500);
}

const { archive, baseline, evidence } = await archivedInputs();
const protocolHash = sha(await readFile(packet + "/protocol.md"));
const ruleHash = sha(await readFile(packet + "/excerpt.ts"));
assert.equal(protocolHash, "3e7edfa600459115792fa5a3d8e7d8cebad8291f0606d8202b73ee56689bf8a5");
assert.equal(ruleHash, "14e337428b7182e18c68a032d08ef708c144995921243b1869f4673b660aaa30");
const plan = await checked<{ queries: { prompt: string; publishers: { key: string; rank: number; url: string }[] }[] }>(
  archive + "/ranked-evidence.json", evidence.ranked_evidence_sha256);
const candidate = structuredClone(baseline);
const queries = [];
for (const [i, prompt] of prompts.entries()) {
  const query = evidence.queries[i]!;
  const ranked = plan.queries[i]!;
  assert(query.prompt === prompt.id && ranked.prompt === prompt.id);
  assert.equal(sha(await readFile(archive + "/ordinary/" + prompt.id + ".json")), query.capture_sha256);
  assert.deepEqual(ranked.publishers.map(({ key, rank }) => ({ key, rank })), query.page_requests);
  assert.deepEqual(baseline.context[prompt.id], query.sources.map(s => s.id));
  const pages = new Map();
  for (const item of ranked.publishers) {
    const receipt = evidence.pages.find(p => p.key === item.key);
    assert(receipt);
    pages.set(item.rank, { receipt, url: item.url, body: await bodyFor(archive, receipt, item.url) });
  }
  const sources = query.sources.map(({ id, sha256 }) => {
    const original = baseline.snapshots[id]!;
    const retrieval = original.retrieval;
    assert(retrieval);
    assert.equal(sha(original.markdown), sha256);
    const organic = retrieval.channel === "organic" ? retrieval : undefined;
    const page = organic ? pages.get(organic.rank) : undefined;
    if (page) assert(page.url === original.url);
    const old = organic?.page?.markdown;
    let picked: ReturnType<typeof selectExcerpt> = [];
    if (old) {
      assert(page?.body && organic);
      const prefixExcerpt = archivedExcerpt(page.body);
      assert.equal(sha(prefixExcerpt), page.receipt.excerpt_sha256);
      assert(prefixExcerpt.trim().replace(/[\uD800-\uDBFF]$/u, "").trimEnd() === old);
      const prefix = organic.snippet + "\n\nFetched page text\n";
      assert(original.markdown === prefix + old);
      picked = selectExcerpt(prompt.text, page.body, old.length);
      const replacement = picked.map(p => p.text).join("\n") || old;
      assert(replacement.length <= old.length);
      candidate.snapshots[id]!.markdown = prefix + replacement;
      const revisedRetrieval = candidate.snapshots[id]!.retrieval;
      assert(revisedRetrieval?.channel === "organic" && revisedRetrieval.page);
      revisedRetrieval.page.markdown = replacement;
    }
    const revised = candidate.snapshots[id]!;
    const revisedRetrieval = revised.retrieval;
    return { id, channel: retrieval.channel, rank: retrieval.rank, baseline_sha256: sha256,
      candidate_sha256: sha(revised.markdown), ...(page && {
        capture_sha256: page.receipt.sha256, page_key: page.receipt.key, full_body_chars: page.body.length,
        full_body_sha256: page.body ? sha(page.body) : null,
        full_prose_passages: publisherProse(page.body).length,
        baseline_chars: old?.length ?? 0, candidate_chars: revisedRetrieval?.channel === "organic" ? revisedRetrieval.page?.markdown.length ?? 0 : 0,
        picks: picked.map(({ line, part, text }) => [line, part, sha(text)]),
      }) };
  });
  queries.push({ prompt: prompt.id, ordinary_sha256: query.capture_sha256, sources });
}
const changed = queries.filter(q => q.sources.some(s => s.baseline_sha256 !== s.candidate_sha256)).length;
const receipt = { protocol_sha256: protocolHash, rule_sha256: ruleHash, prepared_at: new Date().toISOString(),
  baseline_sha256: evidence.sha256, candidate_sha256: sha(json(candidate)),
  ranked_evidence_sha256: evidence.ranked_evidence_sha256, changed_prompts: changed, queries };
if (process.argv[2] === "verify") {
  const existing = JSON.parse(await readFile(output + "/source-manifest.json", "utf8"));
  assert.deepEqual({ ...receipt, prepared_at: existing.prepared_at }, existing);
  assert.equal(sha(await readFile(output + "/candidate.json")), receipt.candidate_sha256);
} else {
  assert.equal(process.argv[2], "freeze");
  await mkdir(output, { recursive: false, mode: 0o700 });
  await seal(output + "/candidate.json", candidate);
  await seal(output + "/source-manifest.json", receipt);
}
console.log("Frozen candidate across", prompts.length, "prompts. Changed prompt inputs:", changed);

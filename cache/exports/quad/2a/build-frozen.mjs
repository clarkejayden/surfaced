import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const [prompts, businesses, raw, real, homeCache, catalog] = await Promise.all([
  read("../prompts.json"), read("../businesses.json"), read("../raw.json"), read("../real.json"),
  read("../../../snapshots/b91baa69e16f2207bde56af595e59253.json"), read("captures.json"),
]);
const engines = ["google_ai_mode", "chatgpt"];
const home = {
  id: "quad-home",
  url: homeCache.value.url,
  kind: "own_site",
  business_id: "quad",
  fetched_at: homeCache.saved_at,
  markdown: homeCache.value.markdown,
};
const target = businesses.find(({ id }) => id === home.business_id);
assert.equal(target?.name, "Quad");
assert.equal(home.url, "https://joinquad.ai");
assert.equal(homeCache.value.status, 200);
assert.ok(home.markdown && target.domains.includes(new URL(home.url).hostname));
assert.equal(prompts.length, 50);
const promptById = new Map(prompts.map((prompt) => [prompt.id, prompt]));
assert.equal(promptById.size, prompts.length);

const redirects = catalog.redirects;
const presentationParams = new Set([
  "entry", "platform", "hl", "l", "order", "TB_context", "TB_iframe", "embed", "height", "modal", "mode",
  "width", "gclsrc", "ref_price", "refob",
]);
const contentParams = new Set(["id", "group_type", "view", "event_type", "page", "categories_or_fulltext", "category_tags", "tag"]);

function publicAddress(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return { reason: "invalid_public_url" };
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.hostname === "request.usestring.ai") return { reason: "invalid_public_url" };
  if (url.hostname === "www.google.com" && url.pathname.startsWith("/maps/dir/")) {
    return { reason: "directions_only" };
  }
  if (/(?:^|\/)(?:home_login|login|login_only|signin|sign-in|auth)(?:\/|$)/i.test(url.pathname)) {
    return { reason: "login_only" };
  }
  url.pathname = url.pathname.replace(/;jsessionid=[^/;]+/gi, "");
  for (const key of [...url.searchParams.keys()]) {
    if (presentationParams.has(key) || key.startsWith("utm_")) url.searchParams.delete(key);
    else assert.ok(contentParams.has(key), `Unreviewed citation query parameter: ${key}`);
  }
  url.searchParams.sort();
  if (!(url.pathname.toLowerCase().endsWith(".pdf") && /^#page=\d+$/.test(url.hash))) url.hash = "";
  const key = url.origin + (url.pathname.replace(/\/+$/, "") || "/") + url.search + url.hash;
  return { key, publicUrl: url.href };
}

const byAddress = new Map();
for (const capture of catalog.captures) {
  const { key } = publicAddress(capture.url);
  assert.ok(key && !byAddress.has(key), `Duplicate or invalid capture: ${capture.url}`);
  assert.equal(capture.status, "public_page_summary");
  assert.ok(capture.http_status === 200 && Date.parse(capture.fetched_at));
  assert.ok(capture.title && capture.summary && capture.summary.length <= 330);
  const id = `page-${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;
  byAddress.set(key, {
    ...capture,
    snapshot: {
      id,
      url: capture.url,
      kind: capture.kind,
      fetched_at: capture.fetched_at,
      markdown: `# ${capture.title}\n\nPublic page summary (captured ${capture.fetched_at.slice(0, 10)} UTC)\n\n${capture.summary}\n`,
    },
  });
}

const join = (engine, prompt, run) => `${engine}|${prompt}|${run}`;
const auditRecords = new Map(real.map((row) => [join(row.engine, row.prompt, row.run), row]));
assert.equal(raw.length, 300);
assert.equal(auditRecords.size, raw.length);
const audited = new Set();
const redirectsUsed = new Set();
const provenance = {
  schema: 1,
  modes: {
    cited: "Same engine and prompt, pooled across the three audit runs",
    homepage: "Conditionally included in every context",
  },
  audit: { raw: "../raw.json", records: "../real.json", citations: "zero-based index in raw row" },
  homepage: { snapshot: home.id, cache: "../../../snapshots/b91baa69e16f2207bde56af595e59253.json", fetched_at: home.fetched_at },
  redirects,
  engines: {},
};

const increment = (tally, key) => tally[key] = (tally[key] ?? 0) + 1;
const outputs = {};
for (const engine of engines) {
  const rows = raw.filter((row) => row.engine === engine);
  assert.equal(rows.length, 150);
  const entries = new Map(prompts.map(({ id }) => [id, { rows: [], direct: new Set() }]));
  const citationStatus = {};
  const unusedDestinations = new Set();
  for (const row of rows) {
    const { prompt_id, run, citations, fetched_at } = row;
    const location = join(engine, prompt_id, run);
    const audit = auditRecords.get(location);
    assert.ok(audit && !audited.has(location));
    assert.equal(audit.status, row.status);
    assert.equal(audit.created_at, fetched_at);
    assert.deepEqual(audit.cited_urls, citations.map(({ url }) => url));
    assert.equal(row.query, promptById.get(prompt_id)?.text);
    audited.add(location);
    const entry = entries.get(prompt_id);
    assert.ok(entry);
    const refs = citations.map(({ url }, index) => {
      let input = url;
      if (new URL(url, "https://invalid.invalid").hostname === "request.usestring.ai") {
        const redirect = redirects.find((r) => r.engine === engine && r.prompt === prompt_id &&
          r.run === run && r.citation === index);
        assert.ok(redirect, `Unrecorded String redirect at ${location} citation ${index}`);
        redirectsUsed.add(redirect);
        input = redirect.destination;
      }
      const { key, publicUrl, reason } = publicAddress(input);
      const capture = byAddress.get(key);
      if (!capture) {
        const status = reason ?? "audit_metadata_only";
        increment(citationStatus, status);
        if (publicUrl) unusedDestinations.add(key);
        return publicUrl ? { status, url: publicUrl } : { status };
      }
      increment(citationStatus, "public_page_summary");
      entry.direct.add(capture.snapshot.id);
      return { status: capture.status, snapshot: capture.snapshot.id };
    });
    entry.rows.push({ run, fetched_at, citations: refs });
  }

  const context = {};
  const snapshots = { [home.id]: home };
  const capturesById = new Map([...byAddress.values()].map((page) => [page.snapshot.id, page.snapshot]));
  const promptSources = {};
  let citedPlacements = 0;
  for (const { id } of prompts) {
    const { rows: promptRows, direct } = entries.get(id);
    assert.deepEqual(promptRows.map(({ run }) => run).sort((a, b) => a - b), [0, 1, 2]);
    const cited = [...direct];
    assert.ok(cited.length, `Missing captured citations for ${engine} ${id}`);
    citedPlacements += cited.length;
    for (const page of cited) snapshots[page] = capturesById.get(page);
    context[id] = [...cited, home.id];
    promptSources[id] = { cited, rows: promptRows };
  }
  provenance.engines[engine] = {
    counts: {
      auditRows: rows.length,
      prompts: prompts.length,
      externalSnapshots: Object.keys(snapshots).length - 1,
      citedPlacements,
      uncapturedPublicDestinations: unusedDestinations.size,
      citationStatus,
    },
    promptSources,
  };
  outputs[`frozen-${engine}.json`] = { id: `quad-columbia-citation-replay-${engine}-v1`, context, snapshots };
}
assert.equal(audited.size, auditRecords.size);
assert.equal(redirectsUsed.size, redirects.length);
assert.ok([...byAddress.values()].every(({ snapshot }) =>
  Object.values(outputs).some(({ snapshots }) => Object.hasOwn(snapshots, snapshot.id))));
outputs["provenance.json"] = provenance;

const check = process.argv[2] === "--check";
assert.ok(check ? process.argv.length === 3 : process.argv.length === 2);
for (const [file, value] of Object.entries(outputs)) {
  const destination = new URL(file, import.meta.url);
  const json = JSON.stringify(value, null, 2) + "\n";
  if (check) assert.equal(await readFile(destination, "utf8"), json, `Stale artifact: ${file}`);
  else await writeFile(destination, json);
}
console.log(JSON.stringify(Object.fromEntries(
  engines.map((engine) => [engine, provenance.engines[engine].counts]),
), null, 2));

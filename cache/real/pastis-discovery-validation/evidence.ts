import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { canonicalOrganicUrl, prepareOrganic } from "../../../src/simulator/organic.js";
import type { SnapshotSet } from "../../../src/shared/types.js";
import { resolveStringSearchLink } from "../../../src/simulator/prepare.js";

export const packet = "cache/real/pastis-discovery-validation";
export const raw = "cache/raw/pastis-discovery-validation";
export const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const stamp = () => new Date().toISOString();
export const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
export const read = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, "utf8"));
export async function optional<T>(path: string): Promise<T | undefined> {
  try {
    return await read<T>(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
export const seal = (path: string, value: unknown) => writeFile(path, json(value), { flag: "wx", mode: 0o400 });
export const compact = (value: string) => value.replace(/\s+/g, " ").trim();
export const where = {
  location: "Meatpacking District, New York, NY",
  coordinates: { latitude: 40.7406, longitude: -74.008, radius: 1000 },
  language: "en",
};
interface SearchResult {
  url?: string;
  title?: string;
  snippet?: string;
}
interface Place {
  url?: string;
  mapsUrl?: string;
  name?: string;
  address?: string;
  category?: string;
}
export interface Capture<T> {
  id?: string;
  args: Record<string, unknown>;
  status: string;
  captured_at: string;
  attempt?: number;
  receipt_sha256?: string;
  attempts?: Array<{ started_at: string; captured_at: string; status: string; error?: string }>;
  data: T | null;
}
interface Search {
  results?: SearchResult[] | null;
  places?: Place[] | null;
  zeroResults?: boolean;
}
interface Publisher {
  url: string;
  key: string;
  rank: number;
}
interface Query {
  prompt: string;
  status: string;
  capture_sha256: string | null;
  fetched_at: string | null;
  candidates: number;
  results: Array<SearchResult & { url: string; rank: number }>;
  places: Place[];
  publishers: Publisher[];
}
interface Page {
  statusCode: number;
  body: string;
}
export const prompts = await read<Array<{id: string; text: string; intent: string; terms: string[]}>>(packet+"/prompts.json");
assert.equal(sha(await readFile(packet+"/prompts.json")), "0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41");
assert.equal(sha(await readFile(packet+"/protocol.md")), "2be5abf9c7f3d48614cbaf24e13e56a289160efab3357ed4b3ae098eb4fa53ba");
assert.equal(sha(await readFile(raw+"/businesses.json")), "b1eaff9bec33fa15091db453042c2227e8c01d51beea095c4832a889af0acec0");
const intents = await read<Record<string, string[]>>(packet+"/intent-queries.json");
assert.equal(sha(await readFile(packet+"/intent-queries.json")), "24ab1264be38714e7411db44841521f6b878f26d013ec1aace42d8571c36c153");
assert.equal(prompts.length, 30);
assert.equal(new Set(prompts.map(p => p.id)).size, 30);
assert.equal(new Set(prompts.map(p => compact(p.text).toLowerCase())).size, 30);

const resolution = new Map<string, Promise<string | undefined>>();
let replayLinks: Map<string,string|null> | undefined;
const replay = process.argv[2] === "replay";
function sanitize(input: string | undefined) {
  const canonical = canonicalOrganicUrl(input);
  if (!canonical) return;
  const url = new URL(canonical);
  if (url.hostname === "request.usestring.ai") return;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|ved$|sa$)/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

async function rankedUrl(value?: string) {
  if (!value?.startsWith("https://request.usestring.ai/v1/search/link/")) return sanitize(value);
  if (replayLinks) {
    const key = sha(value);
    assert(replayLinks.has(key),"Missing replay resolution");
    return replayLinks.get(key) ?? undefined;
  }
  if (!resolution.has(value)) {
    resolution.set(value, resolveStringSearchLink(value).then(sanitize).catch(() => undefined));
  }
  return await resolution.get(value);
}

function eligiblePublisher(url: string) {
  const host = new URL(url).hostname;
  return !/(^|\.)(?:google\.[a-z.]+|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|x\.com|twitter\.com)$/.test(host);
}

async function query(p: typeof prompts[number]): Promise<Query> {
  const path = raw+"/ordinary/"+p.id+".json";
  const capture = await optional<Capture<Search>>(path);
  if (capture) assert.deepEqual(capture.args, { ...where, query: p.text });
  const batch = (capture?.data?.results ?? []).slice(0, 8);
  const results: Query["results"] = [];
  const seen = new Set<string>();
  for (const [index, result] of batch.entries()) {
    const url = await rankedUrl(result.url);
    if (!url || seen.has(url) || (!result.title?.trim() && !result.snippet?.trim())) continue;
    seen.add(url);
    results.push({ ...result, url, rank: index + 1 });
  }
  const places: Place[] = [];
  for (const place of (capture?.data?.places ?? []).slice(0, 3)) {
    const mapsUrl = await rankedUrl(place.mapsUrl);
    const url = mapsUrl ? undefined : await rankedUrl(place.url);
    places.push({ name: place.name, category: place.category, address: place.address, mapsUrl, url });
  }
  const publishers = results.filter(({url}) => eligiblePublisher(url)).slice(0, 3)
    .map(({url, rank}) => ({url, rank, key: sha(url)}));
  return {
    prompt: p.id, status: capture?.status ?? "missing",
    capture_sha256: capture ? sha(await readFile(path)) : null,
    fetched_at: capture?.captured_at ?? null, candidates: batch.length, results, places, publishers,
  };
}

function excerpt(markdown: string) {
  const lines = markdown.split(/\r?\n/).map(s => s.trim())
    .filter(s => s && !/^(?:!\[|\{\s*"@context"|skip to|accept all|manage cookies|javascript is disabled)/i.test(s))
    .map(s => s.replace(/!\[[^\]]*\]\([^)]+\)/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim())
    .filter(s => s.length >= 3 && s.length < 1700);
  const text = [...new Set(lines)].join("\n").slice(0, 2500);
  return /^(just a moment|access to this page has been denied|please enable js and disable any ad blocker|forbidden|attention required)/i.test(text) ? "" : text;
}

async function plan() {
  // Historical helper resolves only String's link metadata. Publisher bodies are fetched by the signed-in tool.
  const queries: Query[] = [];
  for (let offset = 0; offset < prompts.length; offset += 5) {
    queries.push(...await Promise.all(prompts.slice(offset, offset + 5).map(query)));
  }
  const pages = [...new Map(queries.flatMap(q => q.publishers.map(p => [p.key, {key: p.key, args: {url: p.url, format: "markdown"}}] as const))).values()];
  await seal(raw+"/ranked-evidence.json", {queries, pages});
  console.log("Ranked evidence: "+queries.reduce((n,q) => n+q.results.length, 0)+" organic URLs, "+pages.length+" unique page fetches");
}

async function freeze() {
  const links = await read<Record<string,string|null>>(raw+"/discovery-links.json");
  replayLinks = new Map(Object.entries(links));
  const planPath = raw+"/ranked-evidence.json";
  const {queries, pages} = await read<{queries: Query[]; pages: Array<{key: string; args: {url: string}}>}>(planPath);
  const pageIndex = new Map(await Promise.all(pages.map(async ({key, args}) => {
    const path = raw+"/pages/"+key+".json";
    const capture = await optional<Capture<Page>>(path);
    if (capture) assert.equal(capture.args.url, args.url);
    const text = capture?.status === "ok" && capture.data?.statusCode === 200 ? excerpt(capture.data.body) : "";
    const meta = {
      key, status: !capture ? "missing" : capture.status !== "ok" ? capture.status : text ? "ok" : "empty",
      destination_status: capture?.data?.statusCode ?? null,
      captured_at: capture?.captured_at ?? null, sha256: capture ? sha(await readFile(path)) : null,
      excerpt_sha256: text ? sha(text) : null,
    };
    return [key, { text, meta }] as const;
  })));
  const frozenAt = replay ? (await read<{frozen_at:string}>(raw+"/evidence-seal.json")).frozen_at : stamp();
  const searches = Object.fromEntries(queries.map(q => [q.prompt, {
    ...where, query: prompts.find(p => p.id === q.prompt)!.text, fetched_at: q.fetched_at ?? frozenAt,
    // Holes keep the upstream organic rank intact through the importer.
    results: Array.from({length: q.candidates}, (_, i) => {
      const row = q.results.find(r => r.rank === i + 1);
      if (!row) return null;
      const request = q.publishers.find(p => p.rank === row.rank);
      const page = request ? pageIndex.get(request.key) : undefined;
      return page?.text ? { ...row, page_text: page.text, page_fetched_at: page.meta.captured_at } : row;
    }),
    places: q.places,
  }]));
  const pagesForOwnerTag = queries.some(q => q.results.some(r => r.url === "https://pastisnyc.com/"))
    ? [{url:"https://pastisnyc.com/",kind:"own_site",business_id:"pastis"}] : undefined;
  const {set, coverage} = prepareOrganic("pastis-discovery-validation", prompts, searches, pagesForOwnerTag);
  const metadata = {
    frozen_at: frozenAt, sha256: sha(json(set)), ranked_evidence_sha256:sha(await readFile(planPath)),
    pages: [...pageIndex.values()].map(p => p.meta),
    queries: coverage.map((item, i) => {
      const {query: _query, ...stats} = item;
      const q = queries[i]!;
      return {...stats, fetched_at:q.fetched_at, status:q.status, capture_sha256:q.capture_sha256,
        returned_organic:q.candidates, page_requests:q.publishers.map(({key, rank})=>({key, rank})),
        sources:set.context[q.prompt]!.map(id => {
          const s = set.snapshots[id]!;
          return {id, sha256:sha(s.markdown), channel:s.retrieval?.channel, rank:s.retrieval?.rank};
        }),
      };
    }),
  };
  const { candidate, additions, broadReceipts } = await supplement(set);
  if (replay) {
    assert.equal(sha(json(set)),sha(await readFile(raw+"/frozen.json")));
    assert.equal(sha(json(candidate)),sha(await readFile(raw+"/candidate.json")));
    assert.equal(sha(json(metadata)),sha(await readFile(raw+"/evidence-seal.json")));
    const original = await read<{additions:unknown; broad_receipts:unknown; redirect_resolution_sha256:string}>(raw+"/discovery-seal.json");
    assert.equal(sha(json(links)),original.redirect_resolution_sha256);
    assert.deepEqual(additions,original.additions);
    assert.deepEqual(broadReceipts,original.broad_receipts);
    console.log("Replayed the exact frozen baseline and candidate evidence");
    return;
  }
  await seal(raw+"/frozen.json",set);
  await seal(raw+"/candidate.json",candidate);
  await seal(raw+"/discovery-seal.json", {
    frozen_at:frozenAt, sha256:sha(json(candidate)), additions, broad_receipts:broadReceipts,
    redirect_resolution_sha256:sha(json(links)),
  });
  await seal(raw+"/evidence-seal.json",metadata);
  console.log("Frozen "+Object.keys(set.snapshots).length+" sources across "+queries.length+" prompts at "+frozenAt);
}


const normalized = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function includes(text: string, name: string) {
  return (" " + normalized(text) + " ").includes(" " + normalized(name) + " ");
}
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

async function broad(intent: string, query: string, ordinal: number) {
  const identity = intent+"."+ordinal;
  const path = raw+"/ordinary/"+identity+".json";
  const capture = await optional<Capture<Search>>(path);
  if (capture) assert.deepEqual(capture.args, {...where, query});
  const results = await Promise.all((capture?.data?.results ?? []).slice(0,10).map(async (row, i) => ({
    url:await rankedUrl(row.url), title:compact(row.title ?? "").slice(0,250),
    snippet:compact(row.snippet ?? "").slice(0,500), rank:i+1, ordinal, identity,
    captured_at:capture!.captured_at,
  })));
  return {
    results: results.flatMap(row => row.url && eligiblePublisher(row.url)
      ? [{...row, url:row.url, host:new URL(row.url).hostname.replace(/^www\./,"")}] : []),
    places: (capture?.data?.places ?? []).slice(0,10).flatMap((place,i) =>
      place.name && normalized(place.name).length >= 4
        ? [{...place, name:compact(place.name), key:normalized(place.name), rank:i+1, ordinal, identity}] : []),
    receipt: {identity, status:capture?.status ?? "missing", sha256:capture ? sha(await readFile(path)) : null,
      captured_at:capture?.captured_at ?? null},
  };
}

async function supplement(baseline: SnapshotSet) {
  const candidate: SnapshotSet = structuredClone(baseline);
  candidate.id += "-discovery";
  const batches = new Map(await Promise.all(Object.entries(intents).map(async ([intent, queries]) =>
    [intent, await Promise.all(queries.map((query, i) => broad(intent,query,i+1)))] as const)));
  const additions = [];
  for (const p of prompts) {
    const baseIds = baseline.context[p.id]!;
    const sources = baseIds.map(id=>baseline.snapshots[id]!);
    const baseUrls = new Set(sources.map(s=>s.url));
    const runs = batches.get(p.intent)!;
    const places = runs.flatMap(batch=>batch.places)
      .sort((a,b)=>a.rank-b.rank || a.ordinal-b.ordinal);
    const inventory = [...new Map([...places].reverse().map(place=>[place.key,place])).values()];
    const docs = runs.flatMap(batch=>batch.results).filter(doc=>!baseUrls.has(doc.url));
    const novel = inventory.filter(place=>!sources.some(source=>includes(source.markdown,place.name)));
    const related = docs.filter(doc=>p.terms.some(term=>includes(doc.title+" "+doc.snippet,term)));
    const eligible = novel.flatMap(place => {
      const supports = related.filter(doc=>includes(doc.title+" "+doc.snippet,place.name)).sort((a,b)=>a.rank-b.rank || a.ordinal-b.ordinal || compare(a.url,b.url));
      return supports.length ? [{place, supports, hosts:new Set(supports.map(doc=>doc.host)).size}] : [];
    }).sort((a,b)=>b.hosts-a.hosts || a.supports[0]!.rank-b.supports[0]!.rank ||
        a.place.rank-b.place.rank || a.place.ordinal-b.place.ordinal || compare(a.place.key,b.place.key));
    const used = new Set<string>();
    const selected = [];
    for (const {place,supports,hosts} of eligible) {
      const doc = supports[0]!;
      if (used.has(doc.url)) continue;
      selected.push({place,doc,hosts});
      used.add(doc.url);
      if (selected.length === 4) break;
    }
    const supplemental = selected.length >= 2 ? selected.map(({place,doc,hosts})=>{
      const id = sha(JSON.stringify([p.id, "discovery", doc.url, place.key]));
      candidate.snapshots[id] = {
        id, url:doc.url, kind:"other", fetched_at:doc.captured_at,
        markdown:["Search result snippet",doc.title,doc.snippet,"Local place snippet",place.name,
          compact(place.address ?? ""),compact(place.category ?? "")].filter(Boolean).join("\n"),
      };
      candidate.context[p.id]!.push(id);
      return {id, markdown_sha256:sha(candidate.snapshots[id]!.markdown), url_sha256:sha(doc.url),
        publisher:{identity:doc.identity, rank:doc.rank, host:doc.host}, distinct_hosts:hosts,
        place:{identity:place.identity, rank:place.rank}};
    }) : [];
    additions.push({prompt:p.id, place_inventory:inventory.length, novel_places:novel.length,
      descriptor_documents:related.length, eligible:eligible.length, sources:supplemental});
    assert.deepEqual(candidate.context[p.id]!.slice(0,baseIds.length),baseIds);
    for (const id of baseIds) assert.deepEqual(candidate.snapshots[id],baseline.snapshots[id]);
  }
  const broadReceipts = [...batches.values()].flatMap(batch=>batch.map(entry=>entry.receipt));
  return {candidate,additions,broadReceipts};
}

async function resolveDiscovery() {
  // Resolve only the signed String link metadata while the captures are fresh.
  // Publisher web bodies are acquired exclusively by the authenticated fetch tool.
  for (const [intent,queries] of Object.entries(intents)) {
    await Promise.all(queries.map((query,i)=>broad(intent,query,i+1)));
  }
  const links = Object.fromEntries(await Promise.all([...resolution].map(async ([value,destination])=>
    [sha(value),await destination ?? null] as const)));
  await seal(raw+"/discovery-links.json",links);
  console.log("Resolved",Object.values(links).filter(Boolean).length,"of",Object.keys(links).length,"discovery link destinations");
}

if (process.argv[2] === "plan") await plan();
if (process.argv[2] === "resolve-discovery") await resolveDiscovery();
if (process.argv[2] === "freeze" || replay) await freeze();

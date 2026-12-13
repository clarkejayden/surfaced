/**
 * A business's "where to get mentioned" list from its audit export.
 *
 *   NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/mentions-list.ts <export-dir> [out-dir]
 *   NODE_USE_ENV_PROXY=1 OPENAI_API_KEY=... npx tsx src/eval/mentions-list.ts <export-dir> [out-dir] --chatgpt [--runs 3]
 *   npx tsx src/eval/mentions-list.ts <export-dir> [out-dir] --from-audit
 *   npx tsx src/eval/mentions-list.ts <export-dir> [out-dir] --from-capture <captures.json>
 *
 * Reads <export-dir>/prompts.json and businesses.json (the target first, the rest
 * rivals) and takes the geography from raw.json's location and coordinates, the spot
 * the audit asked from.
 *
 * Google (default): one ordinary Google search per question there, ranked by
 * src/fixes/mentions.ts. Searches cache under cache/raw/. Writes <out-dir>/2b/mentions.json.
 *
 * ChatGPT: real ChatGPT runs its own searches, which can return very different pages
 * (for Quad: no Reddit or Quora, mostly the school's student pages). Three sources:
 * - --chatgpt asks OpenAI's web search each question `runs` times from New York (the
 *   audit's ChatGPT location) and ranks the pages the answer cited, in citation order.
 *   Cited pages, not every source the search consulted: for Pastis the consulted list
 *   led with the same news-partner pages (Axios stories from other cities, a travel
 *   essay) whatever the question, while the cited pages were all on topic.
 * - --from-audit reads the citations in raw.json's ChatGPT answers, with no calls.
 * - --from-capture reads every source a capture-chatgpt batch consulted, with no calls.
 *   Check it for unrelated news pages before acting on it.
 * A page counts once per question, at its best rank over the runs. Up to 8 pages per
 * answer. Writes <out-dir>/2b/mentions-chatgpt.json.
 *
 * out-dir defaults to the export dir; pass the business's folder when the export is one
 * live batch inside it. Prints the top of the list.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cached } from "../cache/cache.js";
import { NYC, type ChatGptLocation } from "../engines/chatgpt.js";
import type { Where } from "../engines/string.js";
import { findMentionTargets, rankMentionTargets, type MentionTargets, type QuestionSearch } from "../fixes/mentions.js";
import { openAIModel } from "../shared/openai-model.js";
import type { Business, Prompt } from "../shared/types.js";
import { MAX_SOURCES, openAiSearch, type ChatGptSearch } from "../simulator/capture-chatgpt.js";

const DEPTH = 8;

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** The spot the audit asked from: raw.json's location and coordinates. */
export async function auditWhere(dir: string): Promise<Where> {
  const raw = await read<Array<{ location?: string; coordinates?: { latitude: number; longitude: number; radius?: number } }>>(path.join(dir, "raw.json"));
  const first = raw.find((r) => r.location);
  if (!first?.location) throw new Error(`${dir}/raw.json has no location`);
  const c = first.coordinates;
  return {
    location: first.location,
    ...(c ? { coordinates: { latitude: c.latitude, longitude: c.longitude, ...(c.radius !== undefined ? { radius: c.radius } : {}) } } : {}),
  };
}

/** One question's searches merged: each page at its best rank (1 = first source) over the runs. */
export function mergeRuns(question: string, runs: string[][], depth = DEPTH): QuestionSearch {
  const best = new Map<string, number>();
  for (const sources of runs) {
    sources.slice(0, depth).forEach((url, i) => {
      if (!best.has(url) || i + 1 < best.get(url)!) best.set(url, i + 1);
    });
  }
  return {
    question,
    results: [...best].sort((a, b) => a[1] - b[1]).map(([url, position]) => ({ position, url, title: hostOf(url), snippet: "" })),
  };
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Sources per question from a capture-chatgpt batch (organic-slots-v1), every run. */
export function sourcesFromCapture(capture: { slots: Array<{ prompt?: string; query?: string; status?: string; results?: Array<{ url?: string }> }> }, prompts: Prompt[]) {
  const runs = new Map<string, string[][]>();
  for (const slot of capture.slots) {
    const p = prompts.find((x) => x.id === slot.prompt);
    if (slot.status !== "ok" || !p) continue;
    const urls = (slot.results ?? []).map((r) => r.url).filter((u): u is string => !!u);
    runs.set(p.text, [...(runs.get(p.text) ?? []), urls]);
  }
  return prompts.filter((p) => runs.has(p.text)).map((p) => mergeRuns(p.text, runs.get(p.text)!));
}

/** Ask ChatGPT's search each question `runs` times (cached per run), a few at a time. */
/** Cited pages per question from raw.json's ChatGPT answers, every run. */
export function citationsFromAudit(raw: Array<{ prompt_id: string; engine: string; status?: string; citations?: Array<{ url?: string }> }>, prompts: Prompt[]) {
  const runs = new Map<string, string[][]>();
  for (const r of raw) {
    const p = prompts.find((x) => x.id === r.prompt_id);
    if (r.engine !== "chatgpt" || r.status !== "ok" || !p) continue;
    runs.set(p.text, [...(runs.get(p.text) ?? []), (r.citations ?? []).map((c) => c.url).filter((u): u is string => !!u)]);
  }
  return prompts.filter((p) => runs.has(p.text)).map((p) => mergeRuns(p.text, runs.get(p.text)!));
}

export async function chatGptSources(prompts: Prompt[], runs: number,
  { location = NYC, search = openAiSearch, concurrency = 4, cache = true }: { location?: ChatGptLocation; search?: typeof openAiSearch; concurrency?: number; cache?: boolean } = {}) {
  const jobs = prompts.flatMap((p) => Array.from({ length: runs }, (_, run) => ({ p, run })));
  const got = new Map<string, string[][]>();
  let failed = 0;
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      try {
        const ask = () => search(job!.p.text, location);
        const s = cache ? await cached<ChatGptSearch>("raw/mention-search-chatgpt-v2", { q: job.p.text, location, model: openAIModel(), run: job.run }, ask) : await ask();
        got.set(job.p.text, [...(got.get(job.p.text) ?? []), (s.cited ?? []).slice(0, MAX_SOURCES)]);
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { searches: prompts.filter((p) => got.has(p.text)).map((p) => mergeRuns(p.text, got.get(p.text)!)), failed };
}

function print(name: string, label: string, result: MentionTargets & { failed?: number }) {
  console.log(`${name} (${label}): ${result.searches} questions (${result.failed ?? 0} failed); own site in ${result.own_site_searches}; ${result.pages.length} pages; skipped ${JSON.stringify(result.skipped)}`);
  for (const p of result.pages.slice(0, 25)) {
    console.log(`${String(p.questions.length).padStart(2)} q (${p.top3} top-3)  ${p.channel.padEnd(7)} ${p.url}`);
  }
}

export async function mentionsList(dir: string, where?: Where, outDir = dir) {
  const [prompts, businesses] = await Promise.all([
    read<Prompt[]>(path.join(dir, "prompts.json")),
    read<Business[]>(path.join(dir, "businesses.json")),
  ]);
  const [target, ...rivals] = businesses;
  if (!target) throw new Error(`${dir}/businesses.json is empty`);
  where ??= await auditWhere(dir);
  const result = await findMentionTargets(prompts.map((p) => p.text), where, target, rivals, { depth: DEPTH });
  await mkdir(path.join(outDir, "2b"), { recursive: true });
  await writeFile(path.join(outDir, "2b", "mentions.json"), JSON.stringify({ where, depth: DEPTH, ...result }, null, 2) + "\n");
  print(target.name, "Google", result);
  return result;
}

/** The same list from ChatGPT's own searches: live (`runs` per question) or from a capture file. */
export async function chatGptMentionsList(dir: string, outDir = dir, opts: { runs?: number; capture?: string; audit?: boolean; location?: ChatGptLocation } = {}) {
  const [prompts, businesses] = await Promise.all([
    read<Prompt[]>(path.join(dir, "prompts.json")),
    read<Business[]>(path.join(dir, "businesses.json")),
  ]);
  const [target, ...rivals] = businesses;
  if (!target) throw new Error(`${dir}/businesses.json is empty`);
  const location = opts.location ?? NYC;
  let searches: QuestionSearch[], failed = 0, runs = opts.runs ?? 1;
  if (opts.audit) {
    const raw = await read<Parameters<typeof citationsFromAudit>[0]>(path.join(dir, "raw.json"));
    searches = citationsFromAudit(raw, prompts);
    runs = Math.max(0, ...raw.filter((r) => r.engine === "chatgpt").map((r) => ((r as { run?: number }).run ?? 0) + 1));
    failed = prompts.length - searches.length;
    if (!searches.length) throw new Error(`${dir}/raw.json has no ChatGPT answers; use --chatgpt`);
  } else if (opts.capture) {
    const capture = await read<{ orders?: number; slots: Parameters<typeof sourcesFromCapture>[0]["slots"] }>(opts.capture);
    searches = sourcesFromCapture(capture, prompts);
    runs = capture.orders ?? runs;
    failed = prompts.length - searches.length;
  } else {
    ({ searches, failed } = await chatGptSources(prompts, runs, { location }));
  }
  const result = { ...rankMentionTargets(searches, target, rivals, DEPTH), failed };
  await mkdir(path.join(outDir, "2b"), { recursive: true });
  await writeFile(path.join(outDir, "2b", "mentions-chatgpt.json"), JSON.stringify({
    source: opts.audit ? { audit_citations: path.join(dir, "raw.json") } : opts.capture ? { capture_sources: opts.capture } : { openai_web_search_citations: openAIModel() },
    location, runs, depth: DEPTH, ...result,
  }, null, 2) + "\n");
  print(target.name, `ChatGPT, ${runs} run${runs === 1 ? "" : "s"} per question`, result);
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const positional = args.filter((a, i) => !a.startsWith("--") && !["--runs", "--from-capture"].includes(args[i - 1] ?? ""));
  const [dir, out] = positional;
  if (!dir) {
    console.error("Usage: mentions-list.ts <export-dir> [out-dir] [--chatgpt [--runs N] | --from-audit | --from-capture <captures.json>]");
    process.exit(1);
  }
  const capture = flag("--from-capture");
  const audit = args.includes("--from-audit");
  const run = args.includes("--chatgpt") || capture || audit
    ? chatGptMentionsList(dir, out ?? dir, { runs: Number(flag("--runs") ?? 1), capture, audit })
    : mentionsList(dir, undefined, out ?? dir);
  run.catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

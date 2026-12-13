/**
 * A business's "where to get mentioned" list from its audit export.
 *
 *   NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/mentions-list.ts <export-dir> [out-dir]
 *
 * Reads <export-dir>/prompts.json and businesses.json (the target first, the rest
 * rivals) and takes the geography from raw.json's location and coordinates, the spot
 * the audit asked from. One ordinary Google search per question there, ranked by
 * src/fixes/mentions.ts. Searches cache under cache/raw/. Writes
 * <out-dir>/2b/mentions.json (out-dir defaults to the export dir; pass the business's
 * folder when the export is one live batch inside it) and prints the top of the list.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Where } from "../engines/string.js";
import { findMentionTargets } from "../fixes/mentions.js";
import type { Business, Prompt } from "../shared/types.js";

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
  console.log(`${target.name}: ${result.searches} searches (${result.failed} failed); own site in ${result.own_site_searches}; ${result.pages.length} pages; skipped ${JSON.stringify(result.skipped)}`);
  for (const p of result.pages.slice(0, 25)) {
    console.log(`${String(p.questions.length).padStart(2)} q (${p.top3} top-3)  ${p.channel.padEnd(7)} ${p.url}`);
  }
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("Usage: mentions-list.ts <export-dir> [out-dir]");
    process.exit(1);
  }
  mentionsList(dir, undefined, process.argv[3] ?? dir).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

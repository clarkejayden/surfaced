/**
 * Pull the live audits the site has run into git.
 *
 *   npm run sync-audits             # write new batches and commit them
 *   npm run sync-audits -- --push   # ...and push the current branch
 *   npm run sync-audits -- --dry    # list what's new, write nothing
 *
 * Each batch lands in cache/exports/<business>/<stamp>/ in the shared export
 * format (prompts.json, real.json, businesses.json, raw.json) plus batch.json
 * (when, where, engines, runs, counts). cache/exports/<business>/BATCHES.md
 * lists them. Batches already in the folder are skipped, so it's safe to rerun.
 *
 * SITE picks the deploy (default https://surfaced-5byo.netlify.app).
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AuditBatch, BatchSummary } from "../src/pipeline/audit-store.js";
import { isBatchKey } from "../src/pipeline/audit-store.js";

const SITE = (process.env.SITE ?? "https://surfaced-5byo.netlify.app").replace(/\/+$/, "");
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const EXPORTS = path.join(ROOT, "cache", "exports");
const args = new Set(process.argv.slice(2));
const dry = args.has("--dry");

async function getJson<T>(p: string): Promise<T> {
  const r = await fetch(`${SITE}${p}`);
  if (!r.ok) throw new Error(`${p}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as T;
}

const engineNames = (b: BatchSummary) => b.engines.map((e) => (e === "chatgpt" ? "ChatGPT" : "Google AI Mode")).join(" + ");
const row = (b: BatchSummary) =>
  `| [${b.created_at.replace("T", " ").slice(0, 16)} UTC](${b.key.split("/")[1]}/) | ${engineNames(b)} | ${b.mode} | ${b.runs} | ${b.counts.ok}/${b.counts.answers} | ${b.counts.named_target} |`;

async function writeIndex(business: string, batches: BatchSummary[]) {
  const mine = batches.filter((b) => b.business_id === business && existsSync(path.join(EXPORTS, b.key)));
  if (!mine.length) return;
  const md = `# Live audit batches: ${mine[0]!.business_name}

Every live check the site ran, newest last, pulled by \`npm run sync-audits\`.
Each folder holds the shared export format (prompts.json, real.json,
businesses.json, raw.json with answer text and citations) plus batch.json.

| Batch | Engines | Mode | Runs | Answered | Named ${mine[0]!.business_name} |
| --- | --- | --- | ---: | ---: | ---: |
${mine.map(row).join("\n")}
`;
  await writeFile(path.join(EXPORTS, business, "BATCHES.md"), md);
}

const batches = await getJson<BatchSummary[]>("/api/audits");
const fresh = batches.filter((b) => isBatchKey(b.key) && !existsSync(path.join(EXPORTS, b.key)));
console.log(`${batches.length} batch(es) on ${SITE}, ${fresh.length} new`);
for (const b of fresh) console.log(`  ${b.key}  ${engineNames(b)}, ${b.counts.ok}/${b.counts.answers} answered`);
if (dry || !fresh.length) process.exit(0);

const written: string[] = [];
for (const s of fresh) {
  const batch = await getJson<AuditBatch>(`/api/audits/${s.key}`);
  const dir = path.join(EXPORTS, batch.key);
  await mkdir(dir, { recursive: true });
  const { files, ...meta } = batch;
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(dir, name), JSON.stringify(value, null, 2));
  await writeFile(path.join(dir, "batch.json"), JSON.stringify(meta, null, 2));
  written.push(path.relative(ROOT, dir));
}
for (const business of new Set(fresh.map((b) => b.business_id))) {
  await writeIndex(business, batches);
  written.push(path.relative(ROOT, path.join(EXPORTS, business, "BATCHES.md")));
}

const git = (...a: string[]) => execFileSync("git", a, { cwd: ROOT, stdio: "inherit" });
git("add", "--", ...written);
git("commit", "-m", `Live audits: ${fresh.length} new batch(es) from ${new URL(SITE).host}\n\n${fresh.map((b) => `- ${b.key}: ${engineNames(b)}, ${b.counts.ok}/${b.counts.answers} answered`).join("\n")}`);
if (args.has("--push")) git("push");
console.log(`Committed ${fresh.length} batch(es)${args.has("--push") ? " and pushed" : ""}.`);

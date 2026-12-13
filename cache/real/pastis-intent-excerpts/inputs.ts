import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { Prompt, SnapshotSet } from "../../../src/shared/types.js";

export const packet = "cache/real/pastis-intent-excerpts";
export const prior = "cache/real/pastis-fresh-validation";
export const output = "cache/raw/pastis-intent-excerpts";
export const archive = process.env.PASTIS_ARCHIVE;
export const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
export const read = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, "utf8"));
export const seal = (path: string, value: unknown) =>
  writeFile(path, json(value), { flag: "wx", mode: 0o400 });
export const stamp = () => new Date().toISOString();
export const options = { engine: "google_ai_mode", seed: 19, orders: 3 } as const;
export const modelHash = "8f98192c7eaa614846d27a2dedd082985115431c6483d2d822414ae36fb244ca";
export async function checked<T>(path: string, expected: string): Promise<T> {
  const bytes = await readFile(path);
  assert(sha(bytes) === expected, "Frozen input digest mismatch");
  return JSON.parse(bytes.toString());
}
export const prompts = await checked<Prompt[]>(prior + "/prompts.json",
  "41e68bb9d931ed95591ccf273e8b60ab2c3fb820c9ddc49fbe23fd6023e06a41");
assert.equal(prompts.length, 30);
assert.equal(new Set(prompts.map(p => p.id)).size, 30);

interface PageReceipt { key: string; status: string; sha256: string; excerpt_sha256: string | null }
interface QueryReceipt {
  prompt: string;
  capture_sha256: string;
  sources: { id: string; sha256: string }[];
  page_requests: { key: string; rank: number }[];
}
export interface Receipt {
  sha256: string;
  ranked_evidence_sha256: string;
  pages: PageReceipt[];
  queries: QueryReceipt[];
}
export async function archivedInputs() {
  assert(archive, "Set PASTIS_ARCHIVE to the read-only PR #35 capture directory");
  const manifest = await read<{ evidence_seal_sha256: string; evidence: Receipt;
    registry_sha256: string; observations_sha256: string }>(prior + "/collection-manifest.json");
  const evidence = await checked<Receipt>(archive + "/evidence-seal.json", manifest.evidence_seal_sha256);
  assert.deepEqual(evidence, manifest.evidence);
  const baseline = await checked<SnapshotSet>(archive + "/frozen.json", evidence.sha256);
  return { manifest, evidence, baseline, archive };
}

export async function bodyFor(archivePath: string, receipt: PageReceipt, url: string) {
  assert.equal(sha(url), receipt.key);
  const page = await checked<{ args: { url:string; format:string }; status: string;
    data: { statusCode: number; body: string } | null }>(
    archivePath + "/pages/" + receipt.key + ".json", receipt.sha256);
  assert(page.args.url === url && page.args.format === "markdown");
  return page.status === "ok" && page.data?.statusCode === 200 ? page.data.body : "";
}

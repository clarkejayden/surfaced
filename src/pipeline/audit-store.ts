/**
 * Live audit batches, kept so they reach git. Every live check the site runs
 * is saved as one batch (the four export files plus what was run) in the
 * Netlify Blobs store "audits"; `npm run sync-audits` pulls new batches into
 * cache/exports/<business>/<batch>/ and commits them, so 2a can rerun the
 * frozen simulator on the exact prompts, runs, answer text and citations.
 *
 * Blobs is loaded lazily: the server starts without it, and outside Netlify
 * (local dev, tests) saving is skipped.
 */
import type { AccuracyLabel, EngineId } from "../shared/types.js";
import type { AuditFiles } from "./export.js";

export interface AuditBatch {
  /** `<business_id>/<created_at with : and . as ->`, also the folder name under cache/exports. */
  key: string;
  business_id: string;
  business_name: string;
  created_at: string;
  area: string;
  mode: "fast" | "full";
  engines: EngineId[];
  runs: number;
  counts: { answers: number; ok: number; errors: number; named_target: number };
  files: AuditFiles;
  /** Fact checks from the same run (only for businesses with confirmed facts). */
  facts?: Array<{ question_id: string; label: AccuracyLabel; said: string | null; truth: string }>;
}

export type BatchSummary = Omit<AuditBatch, "files">;

export const batchKey = (businessId: string, createdAt: string) => `${businessId}/${createdAt.replace(/[:.]/g, "-")}`;

/** Keys are `<business>/<stamp>`: two safe path segments, nothing else. */
export const isBatchKey = (key: string) => /^[a-z0-9_-]+\/[0-9TZ-]+$/i.test(key);

async function store() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "audits", consistency: "strong" });
}

const summary = ({ files: _files, ...rest }: AuditBatch): BatchSummary => rest;

export async function saveBatch(batch: AuditBatch): Promise<void> {
  await (await store()).setJSON(batch.key, batch, { metadata: summary(batch) });
}

export async function listBatches(): Promise<BatchSummary[]> {
  const s = await store();
  const { blobs } = await s.list();
  const out: BatchSummary[] = [];
  for (const b of blobs) {
    const meta = await s.getMetadata(b.key);
    if (meta?.metadata) out.push(meta.metadata as unknown as BatchSummary);
  }
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function getBatch(key: string): Promise<AuditBatch | undefined> {
  if (!isBatchKey(key)) return undefined;
  return ((await (await store()).get(key, { type: "json" })) as AuditBatch | null) ?? undefined;
}

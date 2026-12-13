/**
 * Facts owners have confirmed, per business: the draft they saw (so the
 * dashboard can show who said what) and the confirmed sheet AI is graded
 * against. Netlify Blobs ("facts") on Netlify, memory locally.
 */
import type { FactSheet, FactSheetDraft } from "./factsheet.js";

export interface StoredFacts {
  draft: FactSheetDraft;
  sheet: FactSheet;
}

const memory = new Map<string, StoredFacts>();

async function store() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const s = getStore({ name: "facts", consistency: "strong" });
    await s.list({ prefix: "__probe__" });
    return s;
  } catch {
    return null;
  }
}

export async function getConfirmedFacts(businessId: string): Promise<StoredFacts | null> {
  const s = await store();
  return s ? ((await s.get(businessId, { type: "json" })) as StoredFacts | null) : (memory.get(businessId) ?? null);
}

export async function saveConfirmedFacts(businessId: string, facts: StoredFacts): Promise<void> {
  const s = await store();
  if (s) await s.setJSON(businessId, facts);
  else memory.set(businessId, facts);
}

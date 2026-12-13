import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SearchPlace } from "../engines/string.js";
import type { Business, EngineId, Prompt, Snapshot, SnapshotSet } from "../shared/types.js";

export interface SimulationInput {
  target_id: string;
  snapshot_id: string;
  engine: EngineId;
  prompts: Prompt[];
  businesses: Business[];
  frozen: SnapshotSet;
}

export function makeSimulationInput(target: Business, businesses: Business[], prompts: Prompt[], home: Snapshot, places: SearchPlace[]): SimulationInput {
  const cards: Snapshot[] = places.flatMap((place, i) => {
    if (!place.mapsUrl) return [];
    return [{ id: `place-${i}`, kind: "other" as const, url: place.mapsUrl, fetched_at: home.fetched_at,
      markdown: [place.name, place.category, place.address, place.hours].filter(Boolean).join(" · ") }];
  });
  const pages = [home, ...cards];
  const ids = pages.map(p => p.id);
  return {
    target_id: target.id, snapshot_id: home.id, engine: "google_ai_mode", prompts, businesses,
    frozen: { id: randomUUID(), snapshots: Object.fromEntries(pages.map(p => [p.id, p])),
      context: Object.fromEntries(prompts.map(p => [p.id, ids])) },
  };
}

const localDir = () => join(process.env.CACHE_DIR ?? tmpdir(), "surfaced-owner-simulations");

async function store() {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "owner-simulations", consistency: "strong" });
}

export async function saveSimulationInput(input: SimulationInput): Promise<string> {
  const key = `audit-${randomUUID()}`;
  try {
    await (await store()).setJSON(key, input);
  } catch (err) {
    // Netlify Server may expose Blobs without the Netlify Functions environment
    // flags. If Blobs is unavailable, keep the input on the writable instance.
    if (process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      console.warn("[simulation] Blob write failed, saving on this instance:", err instanceof Error ? err.name : "unknown error");
    }
    const directory = localDir();
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, key), JSON.stringify(input), { flag: "wx" });
  }
  return key;
}

export async function loadSimulationInput(key: string): Promise<SimulationInput | undefined> {
  if (!/^audit-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) return undefined;
  try {
    return JSON.parse(await readFile(join(localDir(), key), "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  try {
    return (await (await store()).get(key, { type: "json" })) ?? undefined;
  } catch {
    return undefined;
  }
}

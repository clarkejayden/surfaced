import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resultFor } from "./results-cache.js";

/** Bump when the cached value shapes or request semantics change. */
const CACHE_VERSION = 1;
const defaultDir = fileURLToPath(new URL("../../cache/raw/snapshots/", import.meta.url));

export class SnapshotCacheMiss extends Error {
  constructor() {
    super("Snapshot cache miss in CACHE_ONLY mode");
  }
}

export interface SnapshotCacheOptions {
  dir?: string;
  /** Capture batch label. Changing it refreshes every entry; the same label reuses entries across prompts and restarts. */
  batch?: string;
  cacheOnly?: boolean;
}

export interface CachedRead<T> {
  value: T;
  /** When the remote capture happened (preserved on replay). */
  saved_at: string;
  cached: boolean;
}

/**
 * Persistent cache for successful String reads. `compute` must throw for failures,
 * so failed reads are never stored and are retried on the next run. Descriptors carry
 * everything that changes the remote answer (query/url, location, render method);
 * credentials never belong in them.
 */
export function snapshotCache({ dir, batch, cacheOnly }: SnapshotCacheOptions = {}) {
  const directory = resolve(dir ?? process.env.SNAPSHOT_CACHE_DIR ?? defaultDir);
  const label = (batch ?? process.env.SNAPSHOT_CAPTURE_BATCH ?? "default").trim() || "default";
  const replay = cacheOnly ?? process.env.CACHE_ONLY === "1";
  return {
    directory,
    batch: label,
    async read<T>(descriptor: Record<string, unknown>, compute: () => Promise<T>): Promise<CachedRead<T>> {
      const key = createHash("sha256").update(JSON.stringify([CACHE_VERSION, label, descriptor])).digest("hex");
      let ran = false;
      try {
        const entry = await resultFor(directory, key, replay, async () => {
          const value = await compute();
          ran = true;
          return { saved_at: new Date().toISOString(), value };
        }) as { saved_at: string; value: T };
        return { value: entry.value, saved_at: entry.saved_at, cached: !ran };
      } catch (error) {
        if (replay && error instanceof Error && /cache miss/i.test(error.message)) throw new SnapshotCacheMiss();
        throw error;
      }
    },
  };
}

export type SnapshotCache = ReturnType<typeof snapshotCache>;

/**
 * File cache so the demo never depends on a live API call.
 * Layout: cache/<namespace>/<sha256 of key>.json, e.g. cache/real, cache/simulated,
 * cache/snapshots. Commit only curated demo caches; raw scratch goes in cache/raw/.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** CACHE_DIR overrides; otherwise the repo's cache/ folder. */
const ROOT = process.env.CACHE_DIR ?? fileURLToPath(new URL("../../cache/", import.meta.url));
/** Where writes go when ROOT is read-only (Netlify Server can only write to /tmp). */
const FALLBACK = join(tmpdir(), "surfaced-cache");

const fileName = (key: unknown) => `${createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 32)}.json`;

export async function cacheGet<T>(namespace: string, key: unknown): Promise<T | undefined> {
  for (const root of [ROOT, FALLBACK]) {
    try {
      return JSON.parse(await readFile(join(root, namespace, fileName(key)), "utf8")).value as T;
    } catch {
      // try the next root
    }
  }
  return undefined;
}

export async function cachePut<T>(namespace: string, key: unknown, value: T): Promise<void> {
  const body = JSON.stringify({ key, saved_at: new Date().toISOString(), value }, null, 2);
  for (const root of [ROOT, FALLBACK]) {
    try {
      await mkdir(join(root, namespace), { recursive: true });
      await writeFile(join(root, namespace, fileName(key)), body);
      return;
    } catch {
      // read-only: try the next root
    }
  }
}

/** Return the cached value, or compute it, cache it and return it. Set CACHE_ONLY=1 for the demo. */
export async function cached<T>(namespace: string, key: unknown, compute: () => Promise<T>): Promise<T> {
  const hit = await cacheGet<T>(namespace, key);
  if (hit !== undefined) return hit;
  if (process.env.CACHE_ONLY === "1") throw new Error(`Cache miss in CACHE_ONLY mode: ${namespace}`);
  const value = await compute();
  await cachePut(namespace, key, value);
  return value;
}

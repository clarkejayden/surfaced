import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const MAX_GENERATIONS = 3;
const MAX_CACHED_RESULTS = 8192;

let active = 0;
const waiting: Array<() => void> = [];
const pending = new Map<string, Promise<unknown>>();

async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (active < MAX_GENERATIONS) active++;
  else await new Promise<void>((resolve) => waiting.push(resolve));

  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

async function prune(directory: string): Promise<void> {
  const files = (await readdir(directory)).filter((name) => /^[a-f0-9]{64}\.json$/.test(name));
  if (files.length <= MAX_CACHED_RESULTS) return;

  const entries: Array<{ path: string; time: number }> = [];
  for (const name of files) {
    const path = join(directory, name);
    const info = await stat(path, { throwIfNoEntry: false });
    if (info) entries.push({ path, time: info.mtimeMs });
  }
  entries.sort((a, b) => b.time - a.time || a.path.localeCompare(b.path));
  for (const entry of entries.slice(MAX_CACHED_RESULTS)) await rm(entry.path, { force: true });
}

export async function resultFor(
  directory: string,
  key: string,
  cacheOnly: boolean,
  compute: () => Promise<unknown>,
): Promise<unknown> {
  const file = join(directory, `${key}.json`);
  const pendingKey = JSON.stringify([file, cacheOnly]);
  const existing = pending.get(pendingKey);
  if (existing) return existing;

  const task = limited(async () => {
    try {
      return JSON.parse(await readFile(file, "utf8")) as unknown;
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (cacheOnly) throw new Error("Simulator cache miss in CACHE_ONLY mode");

    const result = await compute();
    await mkdir(directory, { recursive: true });
    const temp = join(directory, `${key}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, JSON.stringify(result), { mode: 0o600 });
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    await prune(directory);
    return result;
  });
  pending.set(pendingKey, task);
  try {
    return await task;
  } finally {
    pending.delete(pendingKey);
  }
}

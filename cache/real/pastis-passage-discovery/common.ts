import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

export const packet = "cache/real/pastis-passage-discovery";
export const raw = "cache/raw/pastis-passage-discovery";
export const discovery = "/Users/kuljotsingh/.codex/worktrees/discovery-validation/surfaced/cache/raw/pastis-discovery-validation";
export const historical = "/Users/kuljotsingh/.codex/worktrees/claude-validation/surfaced/cache/raw/pastis-fresh-validation";
export const originalPacket = "cache/real/pastis-discovery-validation";
export const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const digest = async (path: string) => sha(await readFile(path));
export const stamp = () => new Date().toISOString();
export const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
export async function load<T>(path: string, expected?: string): Promise<T> {
  const bytes = await readFile(path);
  if (expected !== undefined) assert.equal(sha(bytes), expected, path);
  return JSON.parse(bytes.toString());
}
export async function optional<T>(path: string, expected?: string): Promise<T | undefined> {
  try { return await load<T>(path, expected); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}
export const seal = (path: string, value: unknown) => writeFile(path, json(value), {flag:"wx", mode:0o400});
export const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export const where = {
  location:"Meatpacking District, New York, NY",
  coordinates:{latitude:40.7406, longitude:-74.008, radius:1000},
  language:"en",
};
export type Query = {id:string; text:string; intent:string; terms:string[]};
export const queries = () => load<Query[]>(originalPacket+"/prompts.json",
  "0afc5f8ac7b2e6803b00f0ae62cf6f27a988b99e9e2cf422cb3a36ca3bd6ad41");

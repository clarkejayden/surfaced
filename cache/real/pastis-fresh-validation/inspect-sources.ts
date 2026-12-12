// Diagnose missed Pastis recommendations after the evaluation has been scored.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { findMentions } from "../../../src/scoring/match.js";
import type { Business, SnapshotSet } from "../../../src/shared/types.js";

const packet = "cache/real/pastis-fresh-validation";
const raw = "cache/raw/pastis-fresh-validation";
type Slot = { prompt: string; google: { mentions: string[] }; haiku: { mentions: string[] } };
async function read<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8"));
}
const manifest = await read<{ evidence: { sha256: string }; registry_sha256: string }>(packet + "/collection-manifest.json");
const documents = await readFile(raw + "/frozen.json");
const registry = await readFile(raw + "/businesses.json");
const digest = (value: Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(digest(documents), manifest.evidence.sha256);
assert.equal(digest(registry), manifest.registry_sha256);
const frozen: SnapshotSet = JSON.parse(documents.toString("utf8"));
const venues: Business[] = JSON.parse(registry.toString("utf8"));
const pastis = venues.filter(b => b.id === "pastis");
assert.equal(pastis.length, 1);
const rows = await read<Slot[]>(packet + "/observations.json");
const positives = [...new Set(rows.filter(row => row.google.mentions.includes("pastis")).map(row => row.prompt))];
const findings = positives.map(prompt => {
  const slots = rows.filter(row => row.prompt === prompt);
  const sources = frozen.context[prompt]!.filter(id => findMentions(frozen.snapshots[id]!.markdown, pastis).includes("pastis"));
  return {
    prompt,
    google_mentions: slots.filter(row => row.google.mentions.includes("pastis")).length,
    haiku_mentions: slots.filter(row => row.haiku.mentions.includes("pastis")).length,
    matching_source_ids: sources,
  };
});
console.log(JSON.stringify({ frozen_sha256: manifest.evidence.sha256, google_positive_questions: findings }, null, 2));

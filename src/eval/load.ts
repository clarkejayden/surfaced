/**
 * Loads a test business for evaluating 2b without 2a (eval/businesses/<id>/).
 * See eval/README.md for the files and how to run each step.
 */
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  confirmFactSheet,
  draftFactSheet,
  type BusinessInfo,
  type FactSheet,
  type FactSheetDraft,
  type FactSourceReading,
} from "../accuracy/factsheet.js";
import type { Snapshot, SnapshotKind } from "../shared/types.js";

export interface EvalBusinessFile {
  business: BusinessInfo;
  readings: FactSourceReading[];
  corrections?: Record<string, unknown>;
  /** Fact keys nobody has checked yet: questions about them are left out of scoring. */
  unverified?: string[];
  unverified_why?: Record<string, string>;
  confirmed_by: string;
}

export interface EvalBusiness {
  dir: string;
  file: EvalBusinessFile;
  draft: FactSheetDraft;
  sheet: FactSheet;
  unverified: Set<string>;
}

export function businessDir(arg: string | undefined): string {
  if (!arg) throw new Error("Usage: npm run eval:<step> -- <business id or folder>, e.g. pastis");
  const dir = existsSync(arg) ? arg : path.join("eval", "businesses", arg);
  if (!existsSync(path.join(dir, "business.json"))) throw new Error(`No business.json in ${dir}`);
  return dir;
}

export async function loadEvalBusiness(dir: string): Promise<EvalBusiness> {
  const file = JSON.parse(await readFile(path.join(dir, "business.json"), "utf8")) as EvalBusinessFile;
  const draft = draftFactSheet(file.business, file.readings);
  // Confirmed by whoever filled business.json (see confirmed_by), not the owner.
  const sheet = confirmFactSheet(draft, file.corrections as never);
  return { dir, file, draft, sheet, unverified: new Set(file.unverified ?? []) };
}

const KINDS: SnapshotKind[] = ["own_site", "google_business_profile", "yelp"];

/** pages/own_site.md, pages/google_business_profile.md, pages/yelp.md: whichever exist. */
export async function loadPages(b: EvalBusiness): Promise<Snapshot[]> {
  const dir = path.join(b.dir, "pages");
  if (!existsSync(dir)) return [];
  const out: Snapshot[] = [];
  for (const name of (await readdir(dir)).sort()) {
    const kind = name.replace(/\.md$/, "") as SnapshotKind;
    if (!name.endsWith(".md") || !KINDS.includes(kind)) continue;
    const raw = await readFile(path.join(dir, name), "utf8");
    out.push({
      id: `${b.sheet.business_id}:${kind}`,
      url: b.sheet.website ?? "",
      kind,
      business_id: b.sheet.business_id,
      fetched_at: new Date().toISOString(),
      markdown: raw.replace(/<!--[\s\S]*?-->\s*/g, "").trim(),
    });
  }
  return out;
}

/** Markdown table helper. */
export function table(head: string[], rows: string[][]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}

/**
 * Rewrite evaluation without 2a, on a real business's real pages.
 *
 *   npm run eval:rewrites -- pastis
 *
 * Two parts, written to out/rewrite-review.md:
 * 1. Fact-check test (automatic): planted sentences (planted.json), some invented
 *    and some true, are added to a fake rewrite. Reports how many invented claims
 *    the fact-check removed and how many true ones it wrongly removed.
 * 2. Rewrite review (by hand): every strategy that applies is run on every page in
 *    pages/. Templates always; the two LLM strategies only when a rewriter is
 *    configured (OPENAI_API_KEY, or REWRITE_LLM=claude). Each rewrite comes with
 *    what the fact-check removed, warnings, and a short checklist to fill in.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { factCheckRewrite } from "../fixes/factcheck.js";
import { rewriterFromEnv } from "../fixes/llm.js";
import { STRATEGIES, buildFixPackage, generateRewrite, type LlmRewriter, type Rewrite } from "../fixes/strategies.js";
import type { FactSheet } from "../accuracy/factsheet.js";
import type { Snapshot } from "../shared/types.js";
import { businessDir, loadEvalBusiness, loadPages, table } from "./load.js";

export interface Planted {
  text: string;
  should_remove: boolean;
  why: string;
}

export interface PlantedResult {
  rows: Array<Planted & { removed: boolean; reasons: string[] }>;
  caught: number; // invented claims removed
  invented: number;
  wrongly_removed: number; // true claims removed
  supported: number;
}

/** Each planted sentence is checked as its own paragraph of a fake rewrite of `original`. */
export function runPlanted(planted: Planted[], sheet: FactSheet, original: string): PlantedResult {
  const rows = planted.map((p) => {
    const r = factCheckRewrite(`${original}\n\n${p.text}\n`, sheet, original);
    const hit = r.removed.find((x) => p.text.includes(x.sentence) || x.sentence.includes(p.text.replace(/\.$/, "")));
    return { ...p, removed: Boolean(hit), reasons: hit?.reasons ?? [] };
  });
  return {
    rows,
    caught: rows.filter((r) => r.should_remove && r.removed).length,
    invented: rows.filter((r) => r.should_remove).length,
    wrongly_removed: rows.filter((r) => !r.should_remove && r.removed).length,
    supported: rows.filter((r) => !r.should_remove).length,
  };
}

export async function runRewrites(sheet: FactSheet, pages: Snapshot[], llm?: LlmRewriter) {
  const out: Array<{ page: Snapshot; rewrite?: Rewrite; strategy: string; skipped?: string }> = [];
  for (const page of pages) {
    for (const s of Object.values(STRATEGIES)) {
      if (!s.targets.includes(page.kind as never)) continue;
      if (s.needsLlm && !llm) {
        out.push({ page, strategy: s.id, skipped: "needs an LLM rewriter (set OPENAI_API_KEY, or REWRITE_LLM=claude)" });
        continue;
      }
      try {
        out.push({ page, strategy: s.id, rewrite: await generateRewrite(s, { snapshot: page, sheet }, llm) });
      } catch (err) {
        out.push({ page, strategy: s.id, skipped: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  return out;
}

const CHECKLIST = [
  "- [ ] Every fact in it is true (check against the real business, not just the fact sheet)",
  "- [ ] Nothing important from the original was lost",
  "- [ ] It reads like the owner wrote it",
  "- [ ] The owner could paste it as-is",
  "- [ ] The fact-check removals were right (none wrongly removed)",
].join("\n");

async function main() {
  const b = await loadEvalBusiness(businessDir(process.argv[2]));
  const pages = await loadPages(b);
  if (!pages.length) throw new Error(`No pages in ${path.join(b.dir, "pages")} (own_site.md, google_business_profile.md, yelp.md)`);
  const md: string[] = [`# Rewrite evaluation: ${b.sheet.name}`, "", `Generated ${new Date().toISOString()}.`, ""];
  if (b.unverified.size) {
    md.push(`**Unchecked facts:** ${[...b.unverified].join(", ")} are on the fact sheet but nobody has verified them, and the rewrites below state them as fact. Check them before judging those lines.`, "");
  }

  const plantedFile = path.join(b.dir, "planted.json");
  const own = pages.find((p) => p.kind === "own_site") ?? pages[0]!;
  if (existsSync(plantedFile)) {
    const planted = (JSON.parse(await readFile(plantedFile, "utf8")) as { sentences: Planted[] }).sentences;
    const r = runPlanted(planted, b.sheet, own.markdown);
    md.push(
      "## 1. Fact-check test (automatic)",
      "",
      `**Invented claims removed: ${r.caught} of ${r.invented}. True claims wrongly removed: ${r.wrongly_removed} of ${r.supported}.**`,
      "",
      table(
        ["Sentence", "Should remove", "Removed", "OK", "Why planted", "Fact-check reason"],
        r.rows.map((x) => [x.text, x.should_remove ? "yes" : "no", x.removed ? "yes" : "no", x.removed === x.should_remove ? "✓" : "✗", x.why, x.reasons.join("; ") || "-"]),
      ),
      "",
    );
  }

  let llm: LlmRewriter | undefined;
  try {
    llm = rewriterFromEnv();
  } catch (err) {
    md.push(`Rewriter not configured: ${err instanceof Error ? err.message : err}`, "");
  }
  md.push("## 2. Rewrites to review by hand", "", llm ? "LLM rewriter: on." : "LLM rewriter: off (templates only). Set OPENAI_API_KEY in .env to include the two LLM strategies.", "");
  for (const r of await runRewrites(b.sheet, pages, llm)) {
    md.push(`### ${r.strategy} on ${r.page.kind}`, "");
    if (!r.rewrite) {
      md.push(`Skipped: ${r.skipped}`, "");
      continue;
    }
    const pkg = buildFixPackage(r.rewrite, b.sheet);
    md.push(
      `Length: ${r.page.markdown.length} → ${r.rewrite.markdown.length} characters.`,
      r.rewrite.warnings.length ? `Warnings: ${r.rewrite.warnings.join("; ")}` : "Warnings: none.",
      r.rewrite.removed.length
        ? `Fact-check removed:\n${r.rewrite.removed.map((x) => `- "${x.sentence}" (${x.reasons.join("; ")})`).join("\n")}`
        : "Fact-check removed: nothing.",
      "",
      `Where it goes: ${pkg.where}`,
      "",
      "````markdown",
      pkg.paste_text,
      "````",
      "",
      ...(pkg.json_ld_tag ? ["Structured data for the page's <head>:", "", "````html", pkg.json_ld_tag, "````", ""] : []),
      "Your review:",
      "",
      CHECKLIST,
      "",
    );
  }
  await mkdir(path.join(b.dir, "out"), { recursive: true });
  const file = path.join(b.dir, "out", "rewrite-review.md");
  await writeFile(file, md.join("\n"));
  console.log(md.join("\n"));
  console.error(`\nWrote ${file}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

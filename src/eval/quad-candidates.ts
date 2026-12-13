/**
 * Candidate homepages for Quad's lift test, built on 2a's frozen homepage.
 *
 *   OPENAI_API_KEY=... npx tsx src/eval/quad-candidates.ts
 *
 * The frozen capture of joinquad.ai (cache/exports/quad/2a, snapshot quad-home)
 * has no marketing copy: a title, "loading page", hourly event lists and two
 * small JSON-LD blocks. The site's own copy (eval/businesses/quad/pages/own_site.md)
 * is rendered in the browser, so AI's sources never see it.
 *
 * Each candidate keeps the frozen page byte for byte and changes one thing:
 * - copy_as_is: the site's own copy, put where "loading page" is (the fact-check
 *   drops its "browser + ios" line, since Quad has no app)
 * - answer_first_faq, content_improvement, authoritative_tone: a rewrite of that
 *   copy in the same place
 * - structured_data: no text; one more JSON-LD block after the existing two
 * copy_as_is separates "make the copy visible" from "rewrite the copy".
 * Rewriter responses are cached (cache/rewrites), so reruns give the same text.
 *
 * Writes cache/exports/quad/2b/candidates/<id>.md and manifest.json.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { factCheckRewrite } from "../fixes/factcheck.js";
import { rewriterFromEnv } from "../fixes/llm.js";
import { STRATEGIES, buildFixPackage, generateRewrite, type StrategyId } from "../fixes/strategies.js";
import type { Snapshot } from "../shared/types.js";
import { businessDir, loadEvalBusiness, loadPages } from "./load.js";

const FROZEN = "cache/exports/quad/2a/frozen-google_ai_mode.json";
const OUT = "cache/exports/quad/2b/candidates";
const SLOT = "\nloading page\n";

/** Facts AI gets wrong or misses in the baseline, and how to tell a page states them. */
export const FACT_TESTS: Record<string, RegExp> = {
  free: /\bfree\b/i,
  signup: /university email[\s\S]{0,80}google|google[\s\S]{0,80}university email/i,
  deadlines: /\bdeadlines?\b/i,
  no_app: /\b(?:no (?:mobile )?app|website only|app is not available|not available as an app|coming soon)\b|mobile app\?\s*not yet\b/i,
  email: /support@join-quad\.com/i,
  not_official: /\bnot (?:an )?official\b|\bindependent\b/i,
};

export const factsStated = (text: string) => Object.keys(FACT_TESTS).filter((k) => FACT_TESTS[k]!.test(text));

/** Page body without its title, HTML comments and fenced blocks (the JSON-LD goes separately). */
export function bodyOf(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/````?[a-z]*\n[\s\S]*?````?\n?/g, "")
    .replace(/^# .*\n/m, "")
    .trim();
}

export function insertCopy(frozen: string, block: string): string {
  if (!frozen.includes(SLOT)) throw new Error('frozen homepage has no "loading page" line to replace');
  return frozen.replace(SLOT, `\n${block.trim()}\n`);
}

export function appendJsonLd(frozen: string, jsonLdTag: string): string {
  const json = jsonLdTag.replace(/^<script[^>]*>\s*/, "").replace(/\s*<\/script>\s*$/, "");
  return `${frozen.trimEnd()}\n\n\`\`\`json\n${JSON.stringify(JSON.parse(json))}\n\`\`\`\n`;
}

/**
 * The FAQ to hand the founder: the answer-first FAQ block and its JSON-LD, from
 * the current fact sheet, ready to put in the homepage's HTML (not rendered in
 * the browser, or crawlers never see it). Template only: no rewriter calls.
 *
 *   npx tsx src/eval/quad-candidates.ts publish
 *
 * The lift test ran on candidates/answer_first_faq.md; this differs only where
 * the fact sheet or the FAQ template changed since (see publish/README.md).
 */
async function publish() {
  const b = await loadEvalBusiness(businessDir("quad"));
  const own = (await loadPages(b)).find((p) => p.kind === "own_site")!;
  const rewrite = await generateRewrite(STRATEGIES.answer_first_faq, { snapshot: own, sheet: b.sheet });
  const pkg = buildFixPackage(rewrite, b.sheet);
  const block = bodyOf(pkg.paste_text).split(/\n(?=discover what is happening)/)[0]!.trim();
  const checked = factCheckRewrite(block, b.sheet, own.markdown);
  if (checked.removed.length) throw new Error(`fact-check removed: ${checked.removed.map((r) => r.sentence).join(" | ")}`);
  const out = "cache/exports/quad/2b/publish";
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "faq.md"), `${checked.text.trim()}\n`);
  await writeFile(path.join(out, "faq-jsonld.html"), `${pkg.json_ld_tag!.trim()}\n`);
  console.log(checked.text.trim());
  console.log(`\nfacts stated: ${factsStated(checked.text).join(", ")}`);
}

async function main() {
  const b = await loadEvalBusiness(businessDir("quad"));
  const own = (await loadPages(b)).find((p) => p.kind === "own_site");
  if (!own) throw new Error("eval/businesses/quad/pages/own_site.md is missing");
  const set = JSON.parse(await readFile(FROZEN, "utf8")) as { snapshots: Record<string, Snapshot> };
  const frozen = set.snapshots["quad-home"]!.markdown;
  const llm = rewriterFromEnv();
  if (!llm) throw new Error("Set OPENAI_API_KEY (the rewriter) to build the LLM candidates");

  // What a candidate may say: the fact sheet, the site's own copy, and the frozen page.
  const sources = `${own.markdown}\n\n${frozen}`;
  const candidates: Array<{ id: string; label: string; markdown: string; added: string; removed: string[] }> = [];
  const textArm = (id: string, label: string, block: string) => {
    const checked = factCheckRewrite(block, b.sheet, sources);
    candidates.push({
      id,
      label,
      markdown: insertCopy(frozen, checked.text),
      added: checked.text.trim(),
      removed: checked.removed.map((r) => `${r.sentence} (${r.reasons.join("; ")})`),
    });
  };

  textArm("copy_as_is", "The site's own copy, made visible", bodyOf(own.markdown));
  for (const id of ["answer_first_faq", "content_improvement", "authoritative_tone"] as StrategyId[]) {
    const rewrite = await generateRewrite(STRATEGIES[id], { snapshot: own, sheet: b.sheet }, llm);
    textArm(id, STRATEGIES[id].label ?? id, bodyOf(rewrite.markdown));
    candidates.at(-1)!.removed.unshift(...rewrite.removed.map((r) => `${r.sentence} (${r.reasons.join("; ")})`));
  }
  const sd = buildFixPackage(await generateRewrite(STRATEGIES.structured_data, { snapshot: own, sheet: b.sheet }, llm), b.sheet);
  if (!sd.json_ld_tag) throw new Error("structured_data produced no JSON-LD");
  const withLd = appendJsonLd(frozen, sd.json_ld_tag);
  candidates.push({ id: "structured_data", label: "Structured data only", markdown: withLd, added: withLd.slice(frozen.trimEnd().length).trim(), removed: [] });

  await mkdir(OUT, { recursive: true });
  const manifest = {
    _note: "Candidate replacements for snapshot quad-home in cache/exports/quad/2a/frozen-*.json. Each keeps the frozen page and adds one block. Built by src/eval/quad-candidates.ts.",
    snapshot_id: "quad-home",
    frozen_chars: frozen.length,
    baseline_facts_stated: factsStated(frozen),
    candidates: candidates.map((c) => ({
      id: c.id,
      label: c.label,
      file: `${c.id}.md`,
      chars: c.markdown.length,
      added_chars: c.added.length,
      facts_stated: factsStated(c.added),
      fact_check_removed: c.removed,
    })),
  };
  for (const c of candidates) {
    if (!c.markdown.startsWith(frozen.split(SLOT)[0]!)) throw new Error(`${c.id} changed the frozen page before the slot`);
    await writeFile(path.join(OUT, `${c.id}.md`), c.markdown);
  }
  await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(JSON.stringify(manifest, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  (process.argv[2] === "publish" ? publish() : main()).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

/**
 * An export for one business made from another audit's answers to the same questions.
 *
 *   npx tsx src/eval/borrow-answers.ts <source-export> <target-batch> <out-dir>
 *
 * A live batch is often one run of 10 questions, too little to measure how much real
 * AI changes on its own. When a fuller audit already asked those questions from the
 * same spot (Pastis's 50 questions × 3 runs × 2 days cover Santina's 10), its answers
 * are the target's answers too: AI Mode doesn't know who is asking. This keeps the
 * target batch's questions and roster (the target first) and the source's answers to
 * those questions, relabelled for the target, so real-variance.ts can score them:
 *
 *   <out-dir>/prompts.json, businesses.json  from the target batch
 *   <out-dir>/raw.json                       the source's raw.json, those questions only
 *   <out-dir>/variance/raw-<day>.json        the same for each later day in the source
 */
import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Business, Prompt } from "../shared/types.js";

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

type Raw = { prompt_id: string; location?: string; coordinates?: unknown; target_id?: string; target_name?: string };

/** The source's answers to the target's questions, relabelled for the target. Throws if the spot differs or a question is missing. */
export function borrow(source: Raw[], prompts: Prompt[], target: Business, spot: Raw): Raw[] {
  const ids = new Set(prompts.map((p) => p.id));
  const out = source.filter((r) => ids.has(r.prompt_id)).map((r) => ({ ...r, target_id: target.id, target_name: target.name }));
  const missing = [...ids].filter((id) => !out.some((r) => r.prompt_id === id));
  if (missing.length) throw new Error(`source has no answers to ${missing.join(", ")}`);
  const where = (r: Raw) => JSON.stringify([r.location, r.coordinates]);
  if (out.some((r) => where(r) !== where(spot))) throw new Error("source answers were asked from a different spot");
  return out;
}

async function main() {
  const [src, batch, out] = process.argv.slice(2);
  if (!src || !batch || !out) throw new Error("Usage: borrow-answers.ts <source-export> <target-batch> <out-dir>");
  const [prompts, businesses, spot] = await Promise.all([
    read<Prompt[]>(path.join(batch, "prompts.json")),
    read<Business[]>(path.join(batch, "businesses.json")),
    read<Raw[]>(path.join(batch, "raw.json")).then((r) => r[0]!),
  ]);
  const target = businesses[0]!;
  await mkdir(path.join(out, "variance"), { recursive: true });
  await Promise.all(["prompts.json", "businesses.json"].map((f) => copyFile(path.join(batch, f), path.join(out, f))));
  const files = [["raw.json", "raw.json"]];
  for (const f of (await readdir(path.join(src, "variance")).catch(() => [] as string[])).filter((f) => /^raw-\d{4}-\d{2}-\d{2}\.json$/.test(f))) {
    files.push([path.join("variance", f), path.join("variance", f)]);
  }
  for (const [from, to] of files) {
    const rows = borrow(await read<Raw[]>(path.join(src, from!)), prompts, target, spot);
    await writeFile(path.join(out, to!), JSON.stringify(rows, null, 2));
    console.log(`${to}: ${rows.length} answers`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

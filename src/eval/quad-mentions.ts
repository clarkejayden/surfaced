/**
 * Quad's "where to get mentioned" list from its 50 approved questions.
 *
 *   STRING_KEY_VIA_PROXY=1 npx tsx src/eval/quad-mentions.ts
 *
 * One ordinary Google search per question at Columbia (the geography 2a's ordinary
 * capture uses), ranked by src/fixes/mentions.ts. Searches cache under cache/raw/.
 * Writes cache/exports/quad/2b/mentions.json and prints the top of the list.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Where } from "../engines/string.js";
import { findMentionTargets } from "../fixes/mentions.js";
import type { Business, Prompt } from "../shared/types.js";

export const COLUMBIA: Where = {
  location: "Columbia University, New York, NY",
  coordinates: { latitude: 40.8075, longitude: -73.9626, radius: 1000 },
};

async function main() {
  const read = async <T>(f: string) => JSON.parse(await readFile(f, "utf8")) as T;
  const [prompts, businesses] = await Promise.all([
    read<Prompt[]>("cache/exports/quad/prompts.json"),
    read<Business[]>("cache/exports/quad/businesses.json"),
  ]);
  const target = businesses.find((b) => b.id === "quad")!;
  const result = await findMentionTargets(prompts.map((p) => p.text), COLUMBIA, target, businesses.filter((b) => b !== target));
  await mkdir("cache/exports/quad/2b", { recursive: true });
  await writeFile("cache/exports/quad/2b/mentions.json", JSON.stringify({ where: COLUMBIA, depth: 8, ...result }, null, 2) + "\n");
  console.log(`${result.searches} searches (${result.failed} failed); own site in ${result.own_site_searches}; ${result.pages.length} pages; skipped ${JSON.stringify(result.skipped)}`);
  for (const p of result.pages.slice(0, 25)) {
    console.log(`${String(p.questions.length).padStart(2)} q (${p.top3} top-3)  ${p.channel.padEnd(7)} ${p.url}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

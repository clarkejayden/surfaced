/**
 * Run a live onboarding from the terminal and save the dashboard JSON:
 *   npm run onboard -- "Pastis" [--full] [--website https://pastisnyc.com]
 *   npm run onboard -- "Quad" [--full]     (Quad's prompt grid and facts; --quad forces it)
 * Needs STRING_API_KEY or STRING_KEY_VIA_PROXY=1 (and OPENAI_API_KEY for the OpenAI ChatGPT audit in full mode).
 * OPENAI_MODEL can override the gpt-6.1-terra web-search default.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { runOnboarding } from "../src/pipeline/run.js";
import { slugId } from "../src/pipeline/roster.js";

const args = process.argv.slice(2);
const business = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--website");
const website = args.includes("--website") ? args[args.indexOf("--website") + 1] : undefined;
if (!business) {
  console.error('Usage: npm run onboard -- "Business name" [--full] [--website URL] [--quad]');
  process.exit(1);
}
const started = Date.now();
const data = await runOnboarding({
  business,
  website,
  profile: args.includes("--quad") ? "quad" : undefined,
  mode: args.includes("--full") ? "full" : "fast",
  emit: (step, message) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${step}: ${message}`),
});
await mkdir("cache/dashboards", { recursive: true });
const out = `cache/dashboards/${slugId(business)}.json`;
await writeFile(out, JSON.stringify(data, null, 2));
console.log(`\n${data.visibility.headline_text}\nSaved ${out}`);

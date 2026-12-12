/**
 * Netlify build only: delete the analysis scripts that live beside the cached
 * data (cache/**\/*.mjs, e.g. cache/real/pastis-kian/prepare.mjs) from the
 * build's copy of the repo, before Netlify bundles the server.
 *
 * Shipping them with Netlify Server stops it from starting ("No handler was
 * exported and no server started listening within 10000ms"): bisected on
 * 2026-12-12, the same tree boots once these two files are gone. They stay in
 * git for the people who run them; only the deploy drops them.
 */
import { readdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

if (process.env.NETLIFY !== "true") process.exit(0);

const root = fileURLToPath(new URL("../cache/", import.meta.url));
for (const entry of await readdir(root, { recursive: true })) {
  if (!/\.(mjs|cjs)$/.test(entry)) continue;
  await rm(`${root}${entry}`);
  console.log(`[prune] removed cache/${entry} from the deploy`);
}

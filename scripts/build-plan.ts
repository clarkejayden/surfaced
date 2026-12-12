/**
 * Build step after `vite build web`: compute each business's action plan (2b's
 * fix tournament run through 2a's simulator) and publish it as a static file,
 * web/dist/plans/<id>.json, which the dashboard reads.
 *
 * Runs at build time because the Netlify build already has ANTHROPIC_API_KEY,
 * and the long-running server doesn't need the simulator to boot.
 *
 *   - A plan committed in web/public/plans/<id>.json wins: Vite has already
 *     copied it, so nothing is called and the result stays fixed.
 *   - No ANTHROPIC_API_KEY: skip (the dashboard shows the audit only).
 *   - Any failure is logged and the build still succeeds.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildPlan, PLAN_INPUTS } from "../src/plan/plan.js";

const OUT = fileURLToPath(new URL("../web/dist/plans/", import.meta.url));
const PINNED = fileURLToPath(new URL("../web/public/plans/", import.meta.url));

for (const id of Object.keys(PLAN_INPUTS)) {
  if (existsSync(`${PINNED}${id}.json`)) {
    console.log(`[plan] ${id}: using the committed plan`);
    continue;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log(`[plan] ${id}: skipped, no ANTHROPIC_API_KEY`);
    continue;
  }
  const started = Date.now();
  try {
    let last = 0;
    const plan = await buildPlan(id, (message, p) => {
      // Log phase changes and every ~10% so the build log stays readable.
      const pct = p?.total ? Math.floor((p.done / p.total) * 10) : -1;
      if (pct !== last || !p) console.log(`[plan] ${id}: ${message}`);
      last = pct;
    });
    await mkdir(OUT, { recursive: true });
    await writeFile(`${OUT}${id}.json`, JSON.stringify(plan, null, 2));
    console.log(`[plan] ${id}: wrote plans/${id}.json in ${Math.round((Date.now() - started) / 1000)}s (${plan.verdict ? (plan.verdict.real ? "real lift" : `not proven: ${plan.verdict.reasons.join("; ")}`) : "no verdict"}${plan.heldout ? `, held-out lift ${plan.heldout.lift_points} pts` : ""})`);
  } catch (err) {
    console.error(`[plan] ${id}: failed, deploying without a plan:`, err instanceof Error ? err.message : err);
  }
}

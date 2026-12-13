/**
 * "Test a change" on the owner dashboard, backed by 2a's simulator.
 *
 * The owner's text is added to their homepage in a frozen snapshot set, then
 * the simulator answers the same questions on the unchanged and the edited
 * set (same seed and source orders) and we compare how often the business
 * is named. This is a prediction under the condition that AI reads the
 * homepage; the real audit is what measures visibility.
 *
 * Fixtures are bundled as JSON imports so Netlify Server ships them.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import pastisBusinesses from "../../cache/real/pastis-meatpacking/businesses.json" with { type: "json" };
import pastisFrozen from "../../cache/real/pastis-meatpacking/frozen.json" with { type: "json" };
import pastisPrompts from "../../cache/real/pastis-meatpacking/prompts.json" with { type: "json" };
import { scoreVisibility } from "../scoring/score.js";
import type { Business, EngineId, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";
import { createSimulator, withEditedSnapshot } from "../simulator/simulate.js";

import { loadSimulationInput, type SimulationInput } from "./simulation-input.js";

const FIXTURES: Record<string, SimulationInput> = {
  pastis: {
    target_id: "pastis",
    snapshot_id: "pastis-home",
    engine: "google_ai_mode",
    prompts: pastisPrompts as Prompt[],
    businesses: pastisBusinesses as Business[],
    frozen: pastisFrozen as unknown as SnapshotSet,
  },
};

export const ORDERS = 3;
export const SEED = 19;
export const MAX_CHANGE_CHARS = 2000;

export class TestChangeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const canTestChanges = (report: string) => Object.hasOwn(FIXTURES, report);

/** Whether the simulator can generate (or replay) answers on this server. */
export function simulatorReady(): boolean {
  if (process.env.CACHE_ONLY === "1") return true;
  if (process.env.SIMULATOR_GOOGLE_PROVIDER === "gemini") return !!process.env.GEMINI_API_KEY;
  return !!process.env.ANTHROPIC_API_KEY;
}

/** Netlify Server can only write to /tmp; elsewhere use the simulator's own cache folder. */
function cacheDir(): string | undefined {
  if (process.env.SIMULATOR_CACHE_DIR) return undefined; // the simulator reads it itself
  return process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME ? join(tmpdir(), "surfaced-simulated") : undefined;
}

export interface TestChangeResult {
  report: string;
  before: { count: number; of: number };
  after: { count: number; of: number };
  lift_points: number | null;
  questions: number;
  orders: number;
  failed: number;
  predicted: true;
  note: string;
}

export async function testChange(
  input: { report: string; text: string },
  simulate?: SimulateFn,
): Promise<TestChangeResult> {
  const text = input.text?.trim() ?? "";
  if (!text) throw new TestChangeError("Write the change you'd make first.", 400);
  if (text.length > MAX_CHANGE_CHARS) throw new TestChangeError(`Keep the change under ${MAX_CHANGE_CHARS} characters.`, 400);
  const fx = canTestChanges(input.report) ? FIXTURES[input.report] : await loadSimulationInput(input.report);
  if (!fx) throw new TestChangeError("This report has no saved simulation inputs. Run a new check with the business website.", 404);
  if (!simulate && !simulatorReady()) {
    throw new TestChangeError("The simulator's AI key isn't set on this server yet, so it can't test changes.", 503);
  }

  const run = simulate ?? createSimulator({ businesses: fx.businesses, cacheDir: cacheDir() });
  const page = fx.frozen.snapshots[fx.snapshot_id]!;
  const edited = withEditedSnapshot(fx.frozen, page, `${page.markdown.trimEnd()}\n\n${text}\n`, `${fx.frozen.id}-owner-edit`);
  const target = fx.businesses.find((b) => b.id === fx.target_id)!;
  const opts = { engine: fx.engine, orders: ORDERS, seed: SEED };
  const [before, after] = await Promise.all([run(fx.prompts, fx.frozen, opts), run(fx.prompts, edited, opts)]);

  const failed = [...before, ...after].filter((r) => r.status === "error").length;
  if (failed === before.length + after.length) {
    throw new TestChangeError("The simulator couldn't answer any questions just now. Try again in a minute.", 502);
  }
  const slot = (row: typeof before[number]) => JSON.stringify([row.engine, row.prompt, row.run]);
  const scorableAfter = new Map(after.filter(row => row.status === "ok").map(row => [slot(row), row]));
  const pairedBefore = before.filter(row => row.status === "ok" && scorableAfter.has(slot(row)));
  const b = scoreVisibility(pairedBefore, target).mention;
  const a = scoreVisibility(pairedBefore.map(row => scorableAfter.get(slot(row))!), target).mention;
  return {
    report: input.report,
    before: { count: b.count, of: b.of },
    after: { count: a.count, of: a.of },
    lift_points: b.rate === null || a.rate === null ? null : Math.round((a.rate - b.rate) * 100),
    questions: fx.prompts.length,
    orders: ORDERS,
    failed,
    predicted: true,
    note: `Predicted by our simulator, assuming AI reads your homepage. ${fx.prompts.length} questions, each answered ${ORDERS} times. Compared ${b.of} of ${fx.prompts.length * ORDERS} paired answers that scored for both versions.`,
  };
}

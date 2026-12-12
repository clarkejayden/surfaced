/**
 * The owner's action plan: 2b's fix tournament run through 2a's simulator on a
 * business's frozen sources, turned into fix cards with a predicted result.
 *
 * Only businesses with a frozen set can be planned (PLAN_INPUTS). Everything a
 * card says is "predicted": it comes from the simulator reading frozen pages,
 * not from a real engine after the change is published.
 */
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { confirmFactSheet, type FactSheet, type FactSheetDraft, type Facts } from "../accuracy/factsheet.js";
import { footerControl } from "../fixes/diagnosis.js";
import { runFixTournament, type LiftEstimate, type LiftVerdict, type TournamentResult } from "../fixes/lift.js";
import { rewriterFromEnv } from "../fixes/llm.js";
import { buildFixPackage, generateRewrite, pickStrategies, STRATEGIES, type Rewrite, type StrategyId } from "../fixes/strategies.js";
import type { FixView } from "../pipeline/dashboard.js";
import { createSimulator, withEditedSnapshot } from "../simulator/simulate.js";
import type { AnswerRecord, Business, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";

import pastisBusinesses from "../../cache/real/pastis-meatpacking/businesses.json" with { type: "json" };
import pastisDraft from "../../cache/real/pastis-meatpacking/facts-draft.json" with { type: "json" };
import pastisFrozen from "../../cache/real/pastis-meatpacking/frozen.json" with { type: "json" };
import pastisPrompts from "../../cache/real/pastis-meatpacking/prompts.json" with { type: "json" };

const CACHE = fileURLToPath(new URL("../../cache/", import.meta.url));

interface PlanInputs {
  /**
   * The frozen-set inputs, bundled with the code rather than read from cache/
   * at runtime: shipping cache/real's sub-folders via includedFiles kept Netlify
   * Server from starting.
   */
  data: { prompts: unknown; businesses: unknown; frozen: unknown; draft: unknown };
  /** Facts the draft is missing, with where they came from. */
  corrections: Partial<Facts>;
  /** Facts nobody has verified yet: the owner must confirm them before publishing. */
  unverified: string[];
}

/** Businesses with a frozen source set. Add one here once 2a has frozen its sources. */
export const PLAN_INPUTS: Record<string, PlanInputs> = {
  pastis: {
    data: { prompts: pastisPrompts, businesses: pastisBusinesses, frozen: pastisFrozen, draft: pastisDraft },
    corrections: {
      // eval/businesses/pastis/business.json: mains from pastisnyc.com's menu.
      price: { typical_main_usd: [28, 46], bands: { $$$: [31, 50] } },
      // Only the stale OpenTable page (old location) states wheelchair access.
      accessibility: { wheelchair: true },
    },
    unverified: ["Wheelchair access", "Typical main course price"],
  },
};

export const ORDERS = 3;
export const SEED = 19;

export interface PlanProgress {
  done: number;
  total: number;
  phase: "rewrite" | "simulate";
}

export interface PairedExample {
  prompt: string;
  run: number;
  before: { named_target: boolean; named: string[]; text: string };
  after: { named_target: boolean; named: string[]; text: string };
}

export interface Plan {
  business_id: string;
  generated_at: string;
  /** "cached" when replayed from cache/plans, "live" when just computed. */
  source: "live" | "cached";
  facts_confirmed: false;
  unverified: string[];
  /** Winner first (measured on held-out prompts), then the rest by tuning lift. */
  fixes: Array<FixView & { measured_on: "held_out" | "tuning"; strategy: StrategyId; removed_claims: number }>;
  /** The winner's before and after on held-out prompts. */
  heldout: LiftEstimate | null;
  /** The footer edit that should do nothing: the noise floor. */
  control: LiftEstimate | null;
  verdict: LiftVerdict | null;
  /** Answers to the same question before and after the winning fix. */
  examples: PairedExample[];
  calls: number;
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

export function canPlan(businessId: string): boolean {
  return businessId in PLAN_INPUTS;
}

/** A finished plan saved under cache/plans, so the stage demo replays it. */
export async function cachedPlan(businessId: string): Promise<Plan | undefined> {
  try {
    const plan = await readJson<Plan>(join(CACHE, "plans", `${businessId}.json`));
    return { ...plan, source: "cached" };
  } catch {
    return undefined;
  }
}

/** Generator calls the tournament makes, for the progress bar. */
export function expectedCalls(prompts: Prompt[], candidates: number): number {
  const tuning = prompts.filter((p) => p.split === "tuning").length;
  const heldout = prompts.filter((p) => p.split === "holdout").length;
  return ORDERS * (prompts.length + candidates * tuning + 2 * heldout);
}

function examplesFrom(result: TournamentResult, prompts: Prompt[], target: string, limit = 3): PairedExample[] {
  if (!result.winner) return [];
  const text = new Map(prompts.map((p) => [p.id, p.text]));
  const key = (r: AnswerRecord) => `${r.prompt}#${r.run}`;
  const after = new Map(result.records.candidates[result.winner.id]!.filter((r) => r.status === "ok").map((r) => [key(r), r]));
  const view = (r: AnswerRecord) => ({
    named_target: r.businesses_mentioned_in_order.includes(target),
    named: r.businesses_mentioned_in_order,
    text: r.raw_text,
  });
  const pairs = result.records.baseline
    .filter((b) => b.status === "ok" && after.has(key(b)))
    .map((b) => ({ prompt: text.get(b.prompt) ?? b.prompt, run: b.run, before: view(b), after: view(after.get(key(b))!) }));
  // Lead with answers the fix changed in the owner's favour, then any change at all.
  const score = (p: PairedExample) => (!p.before.named_target && p.after.named_target ? 2 : p.before.named_target !== p.after.named_target ? 1 : 0);
  const seen = new Set<string>();
  return pairs
    .sort((a, b) => score(b) - score(a))
    .filter((p) => (seen.has(p.prompt) ? false : (seen.add(p.prompt), true)))
    .slice(0, limit);
}

export async function buildPlan(
  businessId: string,
  onProgress: (message: string, progress?: PlanProgress) => void = () => {},
): Promise<Plan> {
  const inputs = PLAN_INPUTS[businessId];
  if (!inputs) throw new Error(`No frozen sources for ${businessId} yet`);
  const prompts = inputs.data.prompts as Prompt[];
  const businesses = inputs.data.businesses as Business[];
  const baseline = inputs.data.frozen as SnapshotSet;
  const draft = inputs.data.draft as FactSheetDraft;
  const target = businesses.find((b) => b.id === businessId);
  if (!target) throw new Error(`${businessId} is not in its own registry`);
  const sheet: FactSheet = confirmFactSheet(draft, inputs.corrections);
  const home = Object.values(baseline.snapshots).find((s) => s.kind === "own_site" && s.business_id === businessId);
  if (!home) throw new Error(`No frozen copy of ${target.name}'s website`);

  // 1. Draft the fixes. Every rewrite is fact-checked against the sheet first.
  const llm = rewriterFromEnv();
  const strategies = pickStrategies({ fast: true, hasLlm: !!llm });
  onProgress(`Writing ${strategies.length} fixes for ${target.name}'s website, checked against its facts…`, { done: 0, total: strategies.length, phase: "rewrite" });
  const rewrites: Rewrite[] = [];
  for (const strategy of strategies) {
    try {
      rewrites.push(await generateRewrite(strategy, { snapshot: home, sheet }, llm));
      onProgress(`Drafted “${strategy.label}”`, { done: rewrites.length, total: strategies.length, phase: "rewrite" });
    } catch (err) {
      onProgress(`Skipped “${strategy.label}”: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!rewrites.length) throw new Error("No fix could be drafted");

  // 2. Test them: paired before/after runs on identical sources and orders.
  const sim = createSimulator({ businesses, cacheDir: process.env.SIMULATOR_CACHE_DIR ?? join(tmpdir(), "surfaced-simulated") });
  const total = expectedCalls(prompts, rewrites.length);
  let done = 0;
  let lastShown = 0;
  const simulate: SimulateFn = async (ps, set, opts) => {
    const records = await sim(ps, set, opts);
    done += records.length;
    if (done - lastShown >= 6 || done >= total) {
      lastShown = done;
      onProgress(`Simulated ${done} of ${total} AI answers`, { done, total, phase: "simulate" });
    }
    return records;
  };
  onProgress(`Asking the simulator ${prompts.length} customer questions, before and after each fix…`, { done: 0, total, phase: "simulate" });
  const result = await runFixTournament({
    simulate,
    prompts,
    target,
    baseline,
    candidates: rewrites.map((r) => ({
      id: r.strategy,
      label: STRATEGIES[r.strategy].label,
      set: withEditedSnapshot(baseline, home, r.markdown, `${baseline.id}+${r.strategy}`),
    })),
    negativeControl: footerControl(baseline, home.id).set,
    options: { engines: ["google_ai_mode"], orders: ORDERS, seed: SEED },
  });

  // 3. Fix cards: the winner with its held-out number, the rest with tuning numbers.
  const byTuning = [...result.tuning].sort((a, b) => (b.lift.lift_points ?? -Infinity) - (a.lift.lift_points ?? -Infinity));
  const ordered = result.winner ? [result.tuning.find((t) => t.id === result.winner!.id)!, ...byTuning.filter((t) => t.id !== result.winner!.id)] : byTuning;
  const fixes: Plan["fixes"] = ordered.map((t) => {
    const rewrite = rewrites.find((r) => r.strategy === t.id)!;
    const pkg = buildFixPackage(rewrite, sheet);
    const isWinner = t.id === result.winner?.id && result.heldout;
    const lift = isWinner ? result.heldout! : t.lift;
    return {
      id: t.id,
      strategy: rewrite.strategy,
      title: STRATEGIES[rewrite.strategy].label,
      why: STRATEGIES[rewrite.strategy].description,
      where: pkg.where,
      text: pkg.json_ld_tag ? `${pkg.paste_text}\n\n${pkg.json_ld_tag}` : pkg.paste_text,
      lift_points: lift.lift_points ?? undefined,
      range: lift.range95 ?? undefined,
      real: isWinner ? result.verdict?.real : undefined,
      measured_on: isWinner ? "held_out" : "tuning",
      removed_claims: rewrite.removed.length,
    };
  });

  onProgress(result.winner ? `Best fix: ${result.winner.label}` : "No fix could be measured");
  return {
    business_id: businessId,
    generated_at: new Date().toISOString(),
    source: "live",
    facts_confirmed: false,
    unverified: inputs.unverified,
    fixes,
    heldout: result.heldout,
    control: result.negative_control,
    verdict: result.verdict,
    examples: examplesFrom(result, prompts, businessId),
    calls: done,
  };
}

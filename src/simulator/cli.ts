import { readFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { scoreVisibility } from "../scoring/score.js";
import type { AnswerRecord, Business, EngineId, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";
import type { ChatGptLocation } from "../engines/chatgpt.js";
import { calibrateSimulator, compareBaselines, nameAgreement } from "./calibrate.js";
import { demoBaseline, demoBusinesses, demoEdit, demoGenerator, demoPage, demoPrompts, demoTarget } from "./demo.js";
import { editOrganicPage, prepareOrganic, prepareOrganicSlots, searchGeography } from "./organic.js";
import { prepareSnapshots, resolveStringSearchLink, type PrepareOptions } from "./prepare.js";
import { forecastRepeat, type RepeatAudit, type RepeatScope } from "./repeat.js";
import { createSimulator, withEditedSnapshot } from "./simulate.js";

const ENGINES: EngineId[] = ["google_ai_mode", "chatgpt"];

async function json<T>(path: string): Promise<T> {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON in ${path}`);
  }
}

interface SimulationPlan {
  prompts: string;
  businesses: string;
  baseline?: string;
  /** Ordinary prediction can capture and freeze the approved prompts in one call. */
  where?: PrepareOptions["where"];
  cache?: PrepareOptions["cache"];
  pages?: unknown;
  target_business_id: string;
  engines: EngineId[];
  orders: number;
  seed: number;
}

interface RunPlan extends SimulationPlan {
  edit: { snapshot_id?: string; page_urls?: string[]; markdown_file: string; set_id: string };
}

interface CalibrationPlan extends SimulationPlan {
  real: string;
  real_repeat?: string;
  split?: Prompt["split"];
}

type PrepareManifest = Omit<PrepareOptions, "prompts" | "baseline" | "scopeToAudit"> & {
  prompts: Prompt[] | string;
  baseline: AnswerRecord[] | string;
};

async function loadOrganicManifest(file: string) {
  const manifest = await json<{ id: string; prompts: string; searches: string; pages?: unknown }>(file);
  if (typeof manifest?.id !== "string" || !manifest.id.trim() ||
      typeof manifest.prompts !== "string" || !manifest.prompts.trim() ||
      typeof manifest.searches !== "string" || !manifest.searches.trim()) {
    throw new Error("Organic manifest needs an id and JSON paths for prompts and searches");
  }
  const path = (input: string) => resolve(dirname(file), input);
  const [prompts, searches] = await Promise.all([
    json<Prompt[]>(path(manifest.prompts)), json<{ format?: string }>(path(manifest.searches)),
  ]);
  return searches?.format === "organic-slots-v1" ? prepareOrganicSlots(manifest.id, prompts, searches, manifest.pages)
    : prepareOrganic(manifest.id, prompts, searches, manifest.pages);
}

async function loadPrepareManifest(file: string): Promise<PrepareOptions> {
  const manifest = await json<PrepareManifest>(file);
  if (Array.isArray(manifest?.prompts) && Array.isArray(manifest.baseline)) {
    return { ...manifest, prompts: manifest.prompts, baseline: manifest.baseline };
  }
  if (typeof manifest?.prompts !== "string" || !manifest.prompts.trim() ||
      typeof manifest.baseline !== "string" || !manifest.baseline.trim()) {
    throw new Error("Set prompts and baseline to JSON file paths, or supply both as inline arrays");
  }
  if (!manifest.engine || !ENGINES.includes(manifest.engine)) {
    throw new Error("Select engine google_ai_mode or chatgpt in the file-based manifest");
  }
  const path = (input: string) => resolve(dirname(file), input);
  const [prompts, baseline] = await Promise.all([
    json<Prompt[]>(path(manifest.prompts)), json<AnswerRecord[]>(path(manifest.baseline)),
  ]);
  return { ...manifest, prompts, baseline, scopeToAudit: true };
}

interface RepeatAuditFiles {
  prompts: string;
  records: string;
}

async function runRepeatPlan(file: string) {
  const plan = await json<{
    scope: RepeatScope;
    exact: RepeatAuditFiles;
    history: RepeatAuditFiles[];
    question_ids?: string[];
    venue_ids?: string[];
  }>(file);
  if (!Array.isArray(plan?.history)) throw new Error("Provide an explicit history array of audit batches");
  const load = async (audit: RepeatAuditFiles): Promise<RepeatAudit> => {
    if (typeof audit?.prompts !== "string" || !audit.prompts.trim() ||
        typeof audit.records !== "string" || !audit.records.trim()) {
      throw new Error("Each repeat audit needs prompts and records JSON paths");
    }
    const recordsFile = await realpath(resolve(dirname(file), audit.records));
    const [prompts, records] = await Promise.all([
      json<RepeatAudit["prompts"]>(resolve(dirname(file), audit.prompts)),
      json<AnswerRecord[]>(recordsFile),
    ]);
    return { id: recordsFile, prompts, records };
  };
  const [exact, history] = await Promise.all([load(plan.exact), Promise.all(plan.history.map(load))]);
  return {
    audits: { exact: plan.exact, history: plan.history },
    ...forecastRepeat({ ...plan, exact, history }),
  };
}

async function loadInputs(plan: SimulationPlan, planFile: string, allowCapture = false) {
  const path = (relative: string) => resolve(dirname(planFile), relative);
  if (!Array.isArray(plan.engines) || !plan.engines.length || new Set(plan.engines).size !== plan.engines.length ||
      plan.engines.some((engine) => !ENGINES.includes(engine))) {
    throw new Error("Provide distinct simulator engines google_ai_mode and/or chatgpt");
  }
  if (!Number.isSafeInteger(plan.orders) || plan.orders < 1 || !Number.isSafeInteger(plan.seed)) {
    throw new Error("Provide positive integer orders and an integer seed");
  }
  const [prompts, businesses] = await Promise.all([json<Prompt[]>(path(plan.prompts)), json<Business[]>(path(plan.businesses))]);
  const target = businesses.find(({ id }) => id === plan.target_business_id);
  if (!target) throw new Error("Target business is missing from the canonical Business registry");
  const run = createSimulator({ businesses });
  let baseline: SnapshotSet;
  if (plan.baseline) {
    baseline = await json<SnapshotSet>(path(plan.baseline));
    if (baseline.organic && ((plan.where && JSON.stringify(searchGeography(plan.where)) !== JSON.stringify(searchGeography(baseline.organic.where))) ||
        (plan.cache?.batch && plan.cache.batch !== baseline.organic.batch))) {
      throw new Error("Frozen ordinary search batch or geography differs from the plan");
    }
  } else if (allowCapture && plan.where) {
    const { captureOrganicSlots } = await import("./capture-organic.js");
    const connection = process.env.SURFACED_STRING_MCP === "1"
      ? (await import("./string-connection.js")).openStringConnection() : undefined;
    try {
      const capture = await captureOrganicSlots(prompts, { where: plan.where, orders: plan.orders, cache: plan.cache }, connection?.clients);
      baseline = prepareOrganicSlots(capture.batch, prompts, capture, plan.pages).set;
    } finally {
      connection?.close();
    }
  } else throw new Error("Provide a frozen baseline or search geography for ordinary prediction");
  return { path, prompts, baseline, target, run };
}

async function compareEdit(args: {
  run: SimulateFn;
  prompts: Prompt[];
  target: Business;
  baseline: SnapshotSet;
  edited: SnapshotSet;
  engines: EngineId[];
  orders: number;
  seed: number;
  fixture: boolean;
}) {
  const { run, prompts, target, baseline, edited, engines, orders, seed, fixture } = args;
  const runSet = async (set: SnapshotSet) =>
    (await Promise.all(engines.map((engine) => run(prompts, set, { engine, orders, seed })))).flat();
  const before = await runSet(baseline);
  const byId = new Map(prompts.map(p => [p.id, p]));
  const after = baseline.organic ? await Promise.all(before.map(async row => {
    const observation = baseline.organic!.slots[row.prompt]?.[row.run]?.observation;
    if (!observation || JSON.stringify(baseline.context[observation]) === JSON.stringify(edited.context[observation])) {
      return { ...row, snapshot_set_id: edited.id };
    }
    return (await run([byId.get(row.prompt)!], edited, { engine: row.engine, orders, seed, runs: [row.run] }))[0]!;
  })) : await runSet(edited);
  const beforeScore = scoreVisibility(before, target);
  const afterScore = scoreVisibility(after, target);
  const matched = before.map((r, i) => r.status === "ok" && after[i]?.status === "ok");
  const b = baseline.organic ? scoreVisibility(before.filter((_, i) => matched[i]), target).mention.rate : beforeScore.mention.rate;
  const a = baseline.organic ? scoreVisibility(after.filter((_, i) => matched[i]), target).mention.rate : afterScore.mention.rate;
  return {
    evidence: fixture ? "Synthetic offline fixture" : "Predicted visibility from frozen sources",
    target_business_id: target.id,
    engines, orders, seed, paired_scorable: matched.filter(Boolean).length,
    predicted_lift_points: b === null || a === null ? null : (a - b) * 100,
    visibility: { before: beforeScore, after: afterScore },
    before, after,
  };
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));

async function main() {
  const [command, first, second, ...rest] = process.argv.slice(2);
  if (command === "demo" && !first) {
    print(await compareEdit({
      run: createSimulator({
        businesses: demoBusinesses, generators: { google_ai_mode: demoGenerator, chatgpt: demoGenerator },
      }),
      prompts: demoPrompts, target: demoTarget, baseline: demoBaseline,
      edited: withEditedSnapshot(demoBaseline, demoPage, demoEdit, "synthetic-edit"),
      engines: ENGINES, orders: 3, seed: 19, fixture: true,
    }));
  } else if (command === "forecast-repeat" && first && !second) {
    print(await runRepeatPlan(first));
  } else if (command === "capture-organic" && first && !second) {
    const manifest = await json<{ prompts: string; where: PrepareOptions["where"]; orders?: number; cache?: PrepareOptions["cache"] }>(first);
    const prompts = await json<Prompt[]>(resolve(dirname(first), manifest.prompts));
    const { captureOrganic, captureOrganicSlots } = await import("./capture-organic.js");
    const connection = process.env.SURFACED_STRING_MCP === "1"
      ? (await import("./string-connection.js")).openStringConnection() : undefined;
    try {
      print(manifest.orders === undefined ? await captureOrganic(prompts, manifest, connection?.clients)
        : await captureOrganicSlots(prompts, { ...manifest, orders: manifest.orders }, connection?.clients));
    } finally {
      connection?.close();
    }
  } else if (command === "capture-chatgpt" && first && !second) {
    const manifest = await json<{ prompts: string; where: PrepareOptions["where"]; orders: number; location?: ChatGptLocation; cache?: PrepareOptions["cache"] }>(first);
    const prompts = await json<Prompt[]>(resolve(dirname(first), manifest.prompts));
    const { captureChatGptSlots } = await import("./capture-chatgpt.js");
    print(await captureChatGptSlots(prompts, manifest));
  } else if (command === "prepare-organic" && first && !second) {
    const { set, coverage } = await loadOrganicManifest(first);
    console.error(JSON.stringify({ coverage }, null, 2));
    print(set);
  } else if ((command === "prepare" || command === "prepare-forced") && first && !second) {
    const options = await loadPrepareManifest(first);
    const connection = process.env.SURFACED_STRING_MCP === "1"
      ? (await import("./string-connection.js")).openStringConnection() : undefined;
    try {
      const clients = connection && { ...connection.clients, resolveSearchLink: resolveStringSearchLink };
      const { set, failures, capture, coverage } = await prepareSnapshots(options, clients);
      console.error(JSON.stringify({ capture, coverage, failures }, null, 2));
      print(set);
      if (capture.misses || Object.values(set.context).some((pages) => !pages.length)) process.exitCode = 1;
    } finally {
      connection?.close();
    }
  } else if (command === "calibrate" && first && !second) {
    const plan = await json<CalibrationPlan>(first);
    const { path, prompts, baseline, target, run } = await loadInputs(plan, first);
    if (plan.real_repeat && path(plan.real_repeat) === path(plan.real)) {
      throw new Error("Provide a separately collected real repeat");
    }
    const [real, repeat] = await Promise.all([
      json<AnswerRecord[]>(path(plan.real)),
      plan.real_repeat ? json<AnswerRecord[]>(path(plan.real_repeat)) : undefined,
    ]);
    const report = await calibrateSimulator(run, {
      prompts, baseline, real, repeat, targetId: target.id, engines: plan.engines,
      split: plan.split ?? "holdout", orders: plan.orders, seed: plan.seed,
    });
    print(report);
    if (report.reports.some(({ simulated }) => simulated.some(({ status }) => status === "error"))) process.exitCode = 1;
  } else if (command === "predict" && first && !second) {
    const plan = await json<SimulationPlan>(first);
    const { prompts, baseline, target, run } = await loadInputs(plan, first, true);
    if (!baseline.organic) throw new Error("Ordinary prediction needs a repeat-aware organic snapshot set");
    const records = (await Promise.all(plan.engines.map(engine => run(prompts, baseline, {
      engine, orders: plan.orders, seed: plan.seed,
    })))).flat();
    print({ mode: "ordinary_search", visibility: scoreVisibility(records, target), records });
    if (records.some(row => row.status === "error")) process.exitCode = 1;
  } else if (command === "run" && first && !second) {
    const plan = await json<RunPlan>(first);
    const { path, prompts, baseline, target, run } = await loadInputs(plan, first);
    const markdown = await readFile(path(plan.edit.markdown_file), "utf8");
    if (!plan.edit.set_id?.trim() || plan.edit.set_id === baseline.id) {
      throw new Error("Provide a distinct id for the edited snapshot set");
    }
    let edited: SnapshotSet;
    if (plan.edit.page_urls) {
      if (plan.edit.snapshot_id) throw new Error("Select either exact edit URLs or one frozen snapshot");
      edited = editOrganicPage(baseline, target, plan.edit.page_urls, markdown, plan.edit.set_id);
    } else {
      const id = plan.edit.snapshot_id;
      const page = id && Object.hasOwn(baseline.snapshots, id) && baseline.snapshots[id];
      if (!page || !Object.values(baseline.context).some(ids => ids.includes(page.id))) throw new Error("The edited snapshot must be in the frozen prompt context");
      if (page.retrieval && page.business_id !== target.id) throw new Error("The organic edit must belong to the target business");
      edited = withEditedSnapshot(baseline, page, markdown, plan.edit.set_id);
    }
    const report = await compareEdit({
      run, prompts, target, baseline, edited,
      engines: plan.engines, orders: plan.orders, seed: plan.seed, fixture: false,
    });
    print({ mode: baseline.organic ? "ordinary_search_edit" : "frozen_source_edit", ...report });
    if ([...report.before, ...report.after].some(({ status }) => status === "error")) process.exitCode = 1;
  } else if (command === "compare" && first && second) {
    const repeatFile = rest[0] === "--target" ? undefined : rest[0];
    const targetArgs = repeatFile === undefined ? rest : rest.slice(1);
    const [flag, targetId] = targetArgs;
    if (targetArgs.length && (targetArgs.length !== 2 || flag !== "--target" || !targetId?.trim())) {
      throw new Error("Usage: compare <real.json> <simulated.json> [real-repeat.json] [--target <business-id>]");
    }
    const [real, simulated, repeat] = await Promise.all([
      json<AnswerRecord[]>(first), json<AnswerRecord[]>(second), repeatFile ? json<AnswerRecord[]>(repeatFile) : undefined,
    ]);
    if (simulated.some(({ source }) => source !== "simulated") || repeat?.some(({ source }) => source !== "real")) {
      throw new Error("Compare expects real records, simulated baseline records, and optionally another real baseline");
    }
    print({
      simulated_vs_real: compareBaselines(real, simulated, targetId),
      real_repeat_vs_real: repeat === undefined ? null : compareBaselines(real, repeat, targetId),
      names: nameAgreement(real, simulated),
      names_real_repeat: repeat === undefined ? null : nameAgreement(real, repeat),
    });
  } else {
    console.error("Usage: node --import tsx src/simulator/cli.ts demo | forecast-repeat <plan.json> | capture-organic <manifest.json> | capture-chatgpt <manifest.json> | prepare-organic <manifest.json> | prepare-forced <manifest.json> | calibrate <plan.json> | predict <plan.json> | run <plan.json> | compare <real.json> <simulated.json> [real-repeat.json] [--target <business-id>]");
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Simulator CLI failed");
  process.exitCode = 1;
});

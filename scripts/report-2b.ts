/**
 * Add 2b's sections (facts, accuracy, fixes) to a dashboard.
 *
 *   npm run report:2b -- pastis --export cache/real/pastis-meatpacking
 *   npm run publish-report -- pastis
 *   open /?report=pastis
 *
 * The 2b inputs come from eval/businesses/<id>/: the fact sheet (business.json),
 * pasted real answers (answers.json, scored by 2b's rules, not by hand labels) and
 * pages/ (rewritten into paste-ready fixes). The base dashboard is
 * cache/dashboards/<dashboard id>.json from `npm run onboard`, or, with --export,
 * built from an audit export folder (prompts.json, real.json, businesses.json,
 * raw.json). Fixes carry no predicted lift until a simulator tournament is run.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { evaluateAccuracy, questionsFor, type PastedAnswer } from "../src/eval/accuracy-eval.js";
import { businessDir, loadEvalBusiness, loadPages } from "../src/eval/load.js";
import { runRewrites } from "../src/eval/rewrite-eval.js";
import { rewriterFromEnv } from "../src/fixes/llm.js";
import { buildFixPackage } from "../src/fixes/strategies.js";
import type { AuditAnswer } from "../src/pipeline/audit.js";
import { buildDashboard } from "../src/pipeline/build.js";
import type { DashboardData } from "../src/pipeline/dashboard.js";
import { Roster } from "../src/pipeline/roster.js";
import { attach2b } from "../src/pipeline/twob.js";
import type { AnswerRecord, Business, EngineId, Prompt } from "../src/shared/types.js";

interface RawRow {
  prompt_id: string;
  engine: EngineId;
  query: string;
  run: number;
  status: "ok" | "no_answer" | "error";
  area?: string;
  fetched_at?: string;
  answer_text?: string;
  citations?: AuditAnswer extends infer A ? (A extends { ok: true; citations: infer C } ? C : never) : never;
  place_cards?: Array<{ name: string; url?: string; address?: string }>;
  error?: string;
}

const readJson = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** A dashboard from an audit export (the format `exportAudit()` writes). */
export async function dashboardFromExport(dir: string): Promise<DashboardData> {
  const prompts = await readJson<Prompt[]>(path.join(dir, "prompts.json"));
  const records = await readJson<AnswerRecord[]>(path.join(dir, "real.json"));
  const [target, ...others] = await readJson<Business[]>(path.join(dir, "businesses.json"));
  const raw = await readJson<RawRow[]>(path.join(dir, "raw.json"));
  const answers: AuditAnswer[] = raw.map((r) =>
    r.status === "error"
      ? { ok: false, prompt_id: r.prompt_id, engine: r.engine, query: r.query, run: r.run, error: r.error ?? "error" }
      : {
          ok: true,
          prompt_id: r.prompt_id,
          engine: r.engine,
          query: r.query,
          run: r.run,
          text: r.answer_text ?? "",
          citations: r.citations ?? [],
          places: (r.place_cards ?? []).map((p) => ({ name: p.name, url: p.url, address: p.address })),
          fetched_at: r.fetched_at ?? "",
        },
  );
  return buildDashboard({
    roster: new Roster(target!, others),
    prompts,
    records,
    answers,
    engines: [...new Set(raw.map((r) => r.engine))],
    runs: Math.max(0, ...raw.map((r) => r.run)) + 1,
    mode: "fast",
    area: raw[0]?.area ?? "",
    source: "cached",
  });
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args.splice(i, 2)[1] : undefined;
  };
  const exportDir = flag("--export");
  const b = await loadEvalBusiness(businessDir(args[0]));

  let base: DashboardData;
  let id: string;
  if (exportDir) {
    base = await dashboardFromExport(exportDir);
    id = base.business.id;
  } else {
    id = flag("--id") ?? args[0]!;
    const file = `cache/dashboards/${id}.json`;
    if (!existsSync(file)) throw new Error(`No ${file}. Run \`npm run onboard -- "${b.sheet.name}"\` first, or pass --export <audit export folder>.`);
    base = await readJson<DashboardData>(file);
  }
  if (base.business.name.toLowerCase() !== b.sheet.name.toLowerCase()) {
    throw new Error(`Dashboard is for ${base.business.name}, but the 2b inputs are for ${b.sheet.name}`);
  }

  const answersFile = path.join(b.dir, "answers.json");
  const accuracy = existsSync(answersFile)
    ? evaluateAccuracy(b, await questionsFor(b), await readJson<PastedAnswer[]>(answersFile)).report
    : undefined;
  const rewrites = await runRewrites(b.sheet, await loadPages(b), rewriterFromEnv());
  const packages = rewrites.flatMap((r) => (r.rewrite ? [buildFixPackage(r.rewrite, b.sheet)] : []));

  const data = attach2b(base, { draft: b.draft, sheet: b.sheet, unverified: b.unverified, accuracy, packages });
  await mkdir("cache/dashboards", { recursive: true });
  const out = `cache/dashboards/${id}.json`;
  await writeFile(out, JSON.stringify(data, null, 2));
  console.log(`Wrote ${out}: ${data.facts?.length ?? 0} facts, ${data.accuracy?.headline_text ?? "no accuracy"}, ${data.fixes?.length ?? 0} fixes.`);
  console.log(`Next: npm run publish-report -- ${id}, then open /?report=${id}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

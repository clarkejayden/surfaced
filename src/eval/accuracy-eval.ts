/**
 * Accuracy evaluation without 2a: real answers pasted by hand, scored by 2b's
 * rule-based labeller, compared with a person's own labels.
 *
 *   npm run eval:questions -- pastis   writes answers.json to fill in
 *   npm run eval:accuracy  -- pastis   scores it, writes out/accuracy-report.md
 *
 * The number that says how well 2b works is agreement: how often the automatic
 * label matches the label a person gave the same answer.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  labelAnswer,
  loadAccuracyQuestions,
  renderQuestion,
  summarizeAccuracy,
  type AccuracyQuestion,
  type AccuracyResult,
  type TraceEvidence,
} from "../accuracy/score.js";
import type { AccuracyLabel, EngineId } from "../shared/types.js";
import { businessDir, loadEvalBusiness, table, type EvalBusiness } from "./load.js";

export const LABELS: AccuracyLabel[] = ["correct", "wrong", "outdated", "conflated", "missing_or_hedged"];
const ENGINES: EngineId[] = ["google_ai_mode", "chatgpt"];

export interface PastedAnswer {
  question_id: string;
  question: string;
  engine: EngineId;
  run: number;
  /** The engine's full answer, pasted as-is. Leave empty if not asked yet. */
  answer: string;
  /** Your label: correct, wrong, outdated, conflated or missing_or_hedged. */
  my_label: string;
  /** Optional: the source paragraph behind a wrong answer, for outdated or conflated. */
  evidence?: TraceEvidence | null;
  notes?: string;
}

const factKey = (q: AccuracyQuestion) => q.fact?.split(".")[0] ?? null;

export async function questionsFor(b: EvalBusiness): Promise<AccuracyQuestion[]> {
  return loadAccuracyQuestions(b.sheet.type);
}

export function answerTemplate(b: EvalBusiness, questions: AccuracyQuestion[], runs = 1): PastedAnswer[] {
  const out: PastedAnswer[] = [];
  for (const engine of ENGINES)
    for (let run = 1; run <= runs; run++)
      for (const q of questions)
        out.push({ question_id: q.id, question: renderQuestion(q, b.sheet), engine, run, answer: "", my_label: "", evidence: null });
  return out;
}

export interface AgreementRow {
  a: PastedAnswer;
  result: AccuracyResult;
  agree: boolean | null; // null when no hand label was given
}

export interface AccuracyEval {
  rows: AgreementRow[];
  skipped_unverified: number;
  skipped_unanswered: number;
  agreement: { compared: number; agreed: number };
  /** confusion[auto][mine] */
  confusion: Record<string, Record<string, number>>;
  report: ReturnType<typeof summarizeAccuracy>;
}

export function evaluateAccuracy(b: EvalBusiness, questions: AccuracyQuestion[], answers: PastedAnswer[]): AccuracyEval {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const rows: AgreementRow[] = [];
  let skipped_unverified = 0;
  let skipped_unanswered = 0;
  for (const a of answers) {
    const q = byId.get(a.question_id);
    if (!q) throw new Error(`Unknown question_id ${a.question_id}`);
    if (!a.answer.trim()) {
      skipped_unanswered++;
      continue;
    }
    const key = factKey(q);
    if (key && b.unverified.has(key)) {
      skipped_unverified++;
      continue;
    }
    const mine = a.my_label.trim();
    if (mine && !LABELS.includes(mine as AccuracyLabel)) throw new Error(`my_label "${mine}" is not one of ${LABELS.join(", ")}`);
    const result = labelAnswer(q, b.sheet, { question_id: q.id, engine: a.engine, run: a.run, raw_text: a.answer, status: "ok" }, a.evidence ?? undefined);
    if (!result) continue; // identity question: not scored
    rows.push({ a, result, agree: mine ? mine === result.label : null });
  }
  const confusion: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    if (r.agree === null) continue;
    const row = (confusion[r.result.label] ??= {});
    row[r.a.my_label] = (row[r.a.my_label] ?? 0) + 1;
  }
  const compared = rows.filter((r) => r.agree !== null);
  return {
    rows,
    skipped_unverified,
    skipped_unanswered,
    agreement: { compared: compared.length, agreed: compared.filter((r) => r.agree).length },
    confusion,
    report: summarizeAccuracy(rows.map((r) => r.result)),
  };
}

export function formatAccuracyEval(b: EvalBusiness, e: AccuracyEval): string {
  const pct = e.agreement.compared ? `${Math.round((100 * e.agreement.agreed) / e.agreement.compared)}%` : "n/a";
  const out = [
    `# Accuracy evaluation: ${b.sheet.name}`,
    "",
    `Fact sheet: ${b.file.confirmed_by}. Generated ${new Date().toISOString()}.`,
    "",
    `**Agreement with your labels: ${e.agreement.agreed} of ${e.agreement.compared} (${pct}).**`,
    `Headline the dashboard would show: ${e.report.headline_text} (real answers, pasted by hand).`,
    "",
    `Not scored: ${e.skipped_unanswered} unanswered, ${e.skipped_unverified} about unverified facts (${[...b.unverified].join(", ") || "none"}).`,
    "",
    "## Disagreements (read these first)",
    "",
  ];
  const dis = e.rows.filter((r) => r.agree === false);
  out.push(
    dis.length
      ? table(
          ["Question", "Engine", "Run", "Auto", "Yours", "Extracted", "Expected", "Answer"],
          dis.map((r) => [r.a.question_id, r.a.engine, String(r.a.run), r.result.label, r.a.my_label, r.result.extracted ?? "-", r.result.expected, r.a.answer.slice(0, 200)]),
        )
      : "None.",
    "",
    "## Confusion (rows: automatic label, columns: yours)",
    "",
    table(["auto \\ yours", ...LABELS], LABELS.map((l) => [l, ...LABELS.map((m) => String(e.confusion[l]?.[m] ?? 0))])),
    "",
    "## Every scored answer",
    "",
    table(
      ["Question", "Engine", "Run", "Auto", "Yours", "Extracted", "Expected"],
      e.rows.map((r) => [r.a.question_id, r.a.engine, String(r.a.run), r.result.label, r.a.my_label || "-", r.result.extracted ?? "-", r.result.expected]),
    ),
    "",
    "## Per fact (most common label)",
    "",
    table(["Fact", "Label", "Scored"], e.report.facts.map((f) => [f.question_id, f.label, String(f.scored)])),
    "",
  );
  return out.join("\n");
}

async function main() {
  const [mode, arg] = process.argv.slice(2);
  const b = await loadEvalBusiness(businessDir(arg));
  const questions = await questionsFor(b);
  const file = path.join(b.dir, "answers.json");

  if (mode === "questions") {
    if (existsSync(file)) {
      console.log(`${file} already exists; not overwriting. Delete it to start again.`);
    } else {
      await writeFile(file, JSON.stringify(answerTemplate(b, questions), null, 2) + "\n");
      console.log(`Wrote ${file}.`);
    }
    console.log(`\nAsk each question in a fresh chat (Google AI Mode, then ChatGPT), paste the answer, add your label:\n`);
    for (const q of questions) {
      const key = factKey(q);
      const note = key && b.unverified.has(key) ? "   (unverified fact: not scored yet)" : q.fact === null ? "   (identity: not scored)" : "";
      console.log(`- ${renderQuestion(q, b.sheet)}${note}`);
    }
    return;
  }
  if (mode === "score") {
    const answers = JSON.parse(await readFile(file, "utf8")) as PastedAnswer[];
    const e = evaluateAccuracy(b, questions, answers);
    const md = formatAccuracyEval(b, e);
    await mkdir(path.join(b.dir, "out"), { recursive: true });
    await writeFile(path.join(b.dir, "out", "accuracy-report.md"), md);
    console.log(md);
    return;
  }
  throw new Error("Usage: accuracy-eval.ts questions|score <business>");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

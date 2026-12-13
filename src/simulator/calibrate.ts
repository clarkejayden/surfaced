import { countBusinessMentions } from "../scoring/score.js";
import type { AnswerRecord, EngineId, Prompt, SimulateFn, SnapshotSet } from "../shared/types.js";

function group(records: AnswerRecord[]) {
  const buckets = new Map<string, AnswerRecord[]>();
  for (const record of records) {
    const key = JSON.stringify([record.prompt, record.engine]);
    const bucket = buckets.get(key) ?? [];
    bucket.push(record);
    buckets.set(key, bucket);
  }
  return buckets;
}

function summarize(records: AnswerRecord[]) {
  const scored = records.filter(({ status }) => status === "ok").length;
  const error = records.filter(({ status }) => status === "error").length;
  const no_answer = records.filter(({ status }) => status === "no_answer").length;
  const total = records.length;
  return { total, scored, error, no_answer, unknown: total - scored - error - no_answer };
}

/**
 * Compare a saved real baseline against saved simulations or an independent real
 * repeat. Pool the scored answers on each side across shared prompt/engine cells.
 */
export function compareBaselines(real: AnswerRecord[], comparison: AnswerRecord[], targetId?: string) {
  if (real.some((row) => row.source !== "real")) throw new Error("Calibration expects a real baseline");
  const source = comparison[0]?.source ?? null;
  if (comparison.some((row) => row.source !== source)) throw new Error("Calibration comparison mixes real and simulated records");

  const a = group(real);
  const b = group(comparison);
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  const matchedReal: AnswerRecord[] = [];
  const matchedComparison: AnswerRecord[] = [];
  let matchedCells = 0;
  const positives = { caught: 0, missed: 0, unscorable_comparison: 0 };
  const negatives = { false_positive: 0, correct_negative: 0, unscorable_comparison: 0 };
  let noScorableReal = 0;
  let comparisonOnly = 0;
  const cells = keys.map((key) => {
    const first = a.get(key) ?? [];
    const second = b.get(key) ?? [];
    const scoredA = first.filter(({ status }) => status === "ok");
    const scoredB = second.filter(({ status }) => status === "ok");
    const matched = scoredA.length > 0 && scoredB.length > 0;
    if (targetId !== undefined) {
      if (!first.length) {
        comparisonOnly++;
      } else if (!scoredA.length) {
        noScorableReal++;
      } else {
        const realMentioned = scoredA.some((row) => row.businesses_mentioned_in_order.includes(targetId));
        const comparisonMentioned = scoredB.some((row) => row.businesses_mentioned_in_order.includes(targetId));
        if (realMentioned) {
          positives[!scoredB.length ? "unscorable_comparison" : comparisonMentioned ? "caught" : "missed"]++;
        } else {
          negatives[!scoredB.length ? "unscorable_comparison" : comparisonMentioned ? "false_positive" : "correct_negative"]++;
        }
      }
    }
    if (matched) {
      matchedCells++;
      matchedReal.push(...scoredA);
      matchedComparison.push(...scoredB);
    }
    const { prompt, engine } = (first[0] ?? second[0])!;
    return { prompt, engine, real: summarize(first), comparison: summarize(second), matched };
  });
  const coverage = {
    prompt_engines: keys.length,
    matched_scored_prompt_engines: matchedCells,
    real: { ...summarize(real), matched_scored: matchedReal.length },
    comparison: { ...summarize(comparison), matched_scored: matchedComparison.length },
  };
  const realMentions = countBusinessMentions(matchedReal);
  const comparisonMentions = countBusinessMentions(matchedComparison);
  const ids = [...new Set([...realMentions.keys(), ...comparisonMentions.keys()])];
  const businesses = ids.sort((a, b) => a.localeCompare(b)).map((business_id) => {
    const realCount = realMentions.get(business_id) ?? 0;
    const comparisonCount = comparisonMentions.get(business_id) ?? 0;
    const realRate = realCount / matchedReal.length;
    const comparisonRate = comparisonCount / matchedComparison.length;
    return {
      business_id,
      real_mention_count: realCount,
      real_mention_denominator: matchedReal.length,
      real_mention_rate: realRate,
      comparison_mention_count: comparisonCount,
      comparison_mention_denominator: matchedComparison.length,
      comparison_mention_rate: comparisonRate,
      gap_percentage_points: 100 * (comparisonRate - realRate),
    };
  });
  const { correlation, reason } = pearson(businesses, matchedCells);
  const pairedPositives = positives.caught + positives.missed;
  const allPositives = pairedPositives + positives.unscorable_comparison;
  const rate = (of: number) => ({ count: positives.caught, of, rate: of ? positives.caught / of : null });
  return {
    comparison_source: source, coverage, cells, businesses, pearson_r: correlation, reason,
    ...(targetId === undefined ? {} : {
      target_detection: {
        business_id: targetId,
        unit: "prompt_engine" as const,
        real_positive: { total: allPositives, ...positives },
        real_negative: { total: negatives.false_positive + negatives.correct_negative + negatives.unscorable_comparison, ...negatives },
        no_scorable_real: noScorableReal,
        comparison_only: comparisonOnly,
        recall: rate(pairedPositives),
        recovery: rate(allPositives),
      },
    }),
  };
}

function pearson(
  rates: Array<{ real_mention_rate: number; comparison_mention_rate: number }>,
  matched: number,
) {
  if (!matched) return { correlation: null, reason: "no_matched_scored_prompt_engines" };
  if (rates.length < 2) return { correlation: null, reason: "fewer_than_two_named_businesses" };
  const average = (key: keyof typeof rates[number]) =>
    rates.reduce((sum, rate) => sum + rate[key], 0) / rates.length;
  const meanA = average("real_mention_rate");
  const meanB = average("comparison_mention_rate");
  let varA = 0;
  let varB = 0;
  let covariance = 0;
  for (const { real_mention_rate, comparison_mention_rate } of rates) {
    const a = real_mention_rate - meanA;
    const b = comparison_mention_rate - meanB;
    varA += a * a;
    varB += b * b;
    covariance += a * b;
  }
  if (varA <= Number.EPSILON ** 2 * rates.length || varB <= Number.EPSILON ** 2 * rates.length) {
    return { correlation: null, reason: "constant_mention_rates" };
  }
  return { correlation: Math.max(-1, Math.min(1, covariance / Math.sqrt(varA * varB))), reason: null };
}

interface CalibrationInputs {
  prompts: Prompt[];
  split: Prompt["split"];
  baseline: SnapshotSet;
  real: AnswerRecord[];
  repeat?: AnswerRecord[];
  targetId: string;
  engines: EngineId[];
  orders: number;
  seed: number;
}

/** Replay the original pages once per engine on the selected evaluation split. */
export async function calibrateSimulator(simulate: SimulateFn, inputs: CalibrationInputs) {
  const { split, baseline, real, repeat, targetId, engines, orders, seed } = inputs;
  if (split !== "holdout" && split !== "tuning") throw new Error("Calibration split must be holdout or tuning");
  const prompts = inputs.prompts.filter((prompt) => prompt.split === split);
  const ids = new Set(prompts.map((prompt) => prompt.id));
  if (!prompts.length || ids.size !== prompts.length) throw new Error("Calibration needs distinct prompt IDs on the selected split");
  for (const prompt of prompts) {
    for (const id of baseline.context[prompt.id] ?? []) {
      if (baseline.snapshots[id]?.edited_from !== undefined) throw new Error("Calibration requires unchanged snapshots");
    }
  }
  for (const batch of [real, repeat ?? []]) {
    const seen = new Set<string>();
    for (const row of batch) {
      if (row.source !== "real") throw new Error("Calibration expects saved real audit records");
      if (!ids.has(row.prompt) || !engines.includes(row.engine)) continue;
      const key = JSON.stringify([row.prompt, row.engine, row.run]);
      if (seen.has(key)) throw new Error("Duplicate prompt, engine and run in a real audit batch");
      seen.add(key);
    }
  }

  const reports = await Promise.all(engines.map(async (engine) => {
    const inScope = (row: AnswerRecord) => row.engine === engine && ids.has(row.prompt);
    const observed = real.filter(inScope);
    const audited = new Set(observed.filter((row) => row.status === "ok").map((row) => row.prompt));
    const comparable = prompts.filter((prompt) => audited.has(prompt.id));
    const simulated = comparable.length ? await simulate(comparable, baseline, { engine, orders, seed }) : [];
    const comparison = compareBaselines(observed, simulated, targetId);
    const target = comparison.businesses.find((row) => row.business_id === targetId);
    const a = comparison.coverage.real.matched_scored;
    const b = comparison.coverage.comparison.matched_scored;
    const realCount = target?.real_mention_count ?? 0;
    const simulatedCount = target?.comparison_mention_count ?? 0;
    return {
      engine,
      no_scored_real_prompt_ids: prompts.filter((prompt) => !audited.has(prompt.id)).map((prompt) => prompt.id),
      target: {
        business_id: targetId, real_count: realCount, real_denominator: a,
        simulated_count: simulatedCount, simulated_denominator: b,
        gap_percentage_points: a && b ? 100 * (simulatedCount / b - realCount / a) : null,
      },
      simulated_vs_real: comparison,
      real_repeat_vs_real: repeat ? compareBaselines(observed, repeat.filter(inScope), targetId) : null,
      simulated,
    };
  }));
  return { split, prompt_ids: [...ids], snapshot_set_id: baseline.id, seed, orders, reports };
}

/**
 * Question by question, how alike the names are: every business either side
 * names, not only the target. For each prompt/engine cell scored on both sides,
 * every real answer is paired with every comparison answer:
 * - `same_names`: names both answers give, over names either gives (1 when both name nobody);
 * - `comparison_names_real_also_named`: of the names the comparison gives, the share the
 *   real answer gives too (how much of what it says is real);
 * - `real_names_comparison_also_named`: the reverse (how much of the real list it finds).
 * Pairs average within a cell, then cells average with equal weight.
 *
 * `real_vs_real` scores two real answers to the same question (different runs) the
 * same way: the most agreement anyone can expect, since real AI varies on its own.
 * `added` and `dropped` list the businesses the comparison names more or less often
 * than real answers, in questions' worth (summed per-cell rate differences).
 */
export function nameAgreement(real: AnswerRecord[], comparison: AnswerRecord[], limit = 10) {
  const ok = (rows: AnswerRecord[] | undefined) => (rows ?? []).filter(({ status }) => status === "ok");
  const a = group(real);
  const b = group(comparison);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const share = (from: string[], to: string[]) => (from.length ? from.filter((x) => to.includes(x)).length / from.length : null);
  const jaccard = (x: string[], y: string[]) => {
    const union = new Set([...x, ...y]).size;
    return union ? x.filter((n) => y.includes(n)).length / union : 1;
  };
  const cellMeans = { same: [] as number[], precision: [] as number[], recall: [] as number[], selfSame: [] as number[], selfAgain: [] as number[] };
  const names = { real: [] as number[], comparison: [] as number[] };
  const diff = new Map<string, number>();
  let selfCells = 0;
  for (const [key, realRows] of a) {
    const r = ok(realRows);
    const c = ok(b.get(key));
    if (!r.length || !c.length) continue;
    const lists = (rows: AnswerRecord[]) => rows.map((row) => [...new Set(row.businesses_mentioned_in_order)]);
    const rl = lists(r), cl = lists(c);
    const same: number[] = [], precision: number[] = [], recall: number[] = [];
    for (const x of rl) {
      for (const y of cl) {
        same.push(jaccard(x, y));
        const p = share(y, x), q = share(x, y);
        if (p !== null) precision.push(p);
        if (q !== null) recall.push(q);
      }
    }
    cellMeans.same.push(mean(same)!);
    if (precision.length) cellMeans.precision.push(mean(precision)!);
    if (recall.length) cellMeans.recall.push(mean(recall)!);
    names.real.push(mean(rl.map((x) => x.length))!);
    names.comparison.push(mean(cl.map((x) => x.length))!);
    if (rl.length > 1) {
      selfCells++;
      const s: number[] = [], again: number[] = [];
      for (let i = 0; i < rl.length; i++) {
        for (let j = i + 1; j < rl.length; j++) {
          s.push(jaccard(rl[i]!, rl[j]!));
          for (const [from, to] of [[rl[i]!, rl[j]!], [rl[j]!, rl[i]!]] as const) {
            const v = share(from, to);
            if (v !== null) again.push(v);
          }
        }
      }
      cellMeans.selfSame.push(mean(s)!);
      if (again.length) cellMeans.selfAgain.push(mean(again)!);
    }
    const rate = (lists: string[][], id: string) => lists.filter((x) => x.includes(id)).length / lists.length;
    for (const id of new Set([...rl.flat(), ...cl.flat()])) diff.set(id, (diff.get(id) ?? 0) + rate(cl, id) - rate(rl, id));
  }
  const round = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);
  const ranked = [...diff.entries()].map(([business_id, questions]) => ({ business_id, questions: round(questions)! }));
  return {
    cells: cellMeans.same.length,
    comparison_vs_real: {
      same_names: round(mean(cellMeans.same)),
      comparison_names_real_also_named: round(mean(cellMeans.precision)),
      real_names_comparison_also_named: round(mean(cellMeans.recall)),
    },
    real_vs_real: selfCells
      ? { cells: selfCells, same_names: round(mean(cellMeans.selfSame)), named_again: round(mean(cellMeans.selfAgain)) }
      : null,
    names_per_answer: { real: round(mean(names.real)), comparison: round(mean(names.comparison)) },
    added: ranked.filter((x) => x.questions > 0).sort((x, y) => y.questions - x.questions).slice(0, limit),
    dropped: ranked.filter((x) => x.questions < 0).sort((x, y) => x.questions - y.questions).slice(0, limit),
  };
}

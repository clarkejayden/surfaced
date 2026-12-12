/**
 * The one scoring script. Used for the real audit and for every simulator
 * before/after comparison. Agreed 2026-12-12:
 *
 * - Headline = mention rate: answers that name the target over scored answers,
 *   always shown with raw counts.
 * - Scored answers = status "ok". Errors and "no AI answer" rows are counted
 *   but never treated as losses.
 * - Average rank, share of voice and citation rate sit behind the headline.
 * - Accuracy is scored separately (src/scoring/accuracy, owned by 2b) and is
 *   never mixed into this score.
 */
import { urlBelongsTo } from "./match.js";
import type { AnswerRecord, Business, EngineId } from "../shared/types.js";

export interface RateWithCounts {
  count: number;
  of: number;
  /** null when `of` is 0: show "Not measured", never 0%. */
  rate: number | null;
}

export interface VisibilityMetrics {
  /** The headline: answers naming the target. */
  mention: RateWithCounts;
  /** Answers citing one of the target's own domains. */
  citation: RateWithCounts;
  /** Mean 1-based position among businesses named, over answers that name the target. */
  average_rank: number | null;
  /** Target mentions over all business mentions in scored answers. */
  share_of_voice: RateWithCounts;
  rows: { total: number; scored: number; error: number; no_answer: number };
}

export interface VisibilityReport extends VisibilityMetrics {
  headline_text: string;
  by_engine: Partial<Record<EngineId, VisibilityMetrics>>;
  /** Every business named, ranked by the share of scored answers naming it. */
  ladder: Array<{ business_id: string } & RateWithCounts>;
}

const rate = (count: number, of: number): RateWithCounts => ({
  count,
  of,
  rate: of === 0 ? null : count / of,
});

function metrics(records: AnswerRecord[], target: Business): VisibilityMetrics {
  const scored = records.filter((r) => r.status === "ok");
  let named = 0;
  let cited = 0;
  let rankSum = 0;
  let targetMentions = 0;
  let allMentions = 0;

  for (const r of scored) {
    const pos = r.businesses_mentioned_in_order.indexOf(target.id);
    if (pos >= 0) {
      named++;
      rankSum += pos + 1;
      targetMentions++;
    }
    allMentions += r.businesses_mentioned_in_order.length;
    if (r.cited_urls.some((u) => urlBelongsTo(u, target))) cited++;
  }

  return {
    mention: rate(named, scored.length),
    citation: rate(cited, scored.length),
    average_rank: named === 0 ? null : rankSum / named,
    share_of_voice: rate(targetMentions, allMentions),
    rows: {
      total: records.length,
      scored: scored.length,
      error: records.filter((r) => r.status === "error").length,
      no_answer: records.filter((r) => r.status === "no_answer").length,
    },
  };
}

export function formatHeadline(m: RateWithCounts): string {
  if (m.rate === null) return "Not measured: no answers were scored";
  return `Named in ${m.count} of ${m.of} answers (${(m.rate * 100).toFixed(1)}%)`;
}

/** Count each canonical business at most once in each scored answer. */
export function countBusinessMentions(scored: readonly AnswerRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of scored) {
    for (const id of new Set(r.businesses_mentioned_in_order)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export function scoreVisibility(records: AnswerRecord[], target: Business): VisibilityReport {
  const overall = metrics(records, target);

  const by_engine: VisibilityReport["by_engine"] = {};
  for (const engine of new Set(records.map((r) => r.engine))) {
    by_engine[engine] = metrics(records.filter((r) => r.engine === engine), target);
  }

  const scored = records.filter((r) => r.status === "ok");
  const ladder = [...countBusinessMentions(scored)]
    .map(([business_id, n]) => ({ business_id, ...rate(n, scored.length) }))
    .sort((a, b) => b.count - a.count || a.business_id.localeCompare(b.business_id));

  return { ...overall, headline_text: formatHeadline(overall.mention), by_engine, ladder };
}

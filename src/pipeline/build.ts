/**
 * Turns audit records into the dashboard document: the headline from the
 * shared scoring script, the ranking, per-intent and per-prompt results, and
 * plain-language insights with the evidence behind each one.
 */
import { urlBelongsTo } from "../scoring/match.js";
import { scoreVisibility, type RateWithCounts } from "../scoring/score.js";
import type { AnswerRecord, EngineId, Prompt } from "../shared/types.js";
import type { AuditAnswer } from "./audit.js";
import type { AnswerView, Count, DashboardData, Insight } from "./dashboard.js";
import type { Roster } from "./roster.js";
import { sentenceNaming } from "./trace.js";

export const INTENT_LABELS: Record<string, string> = {
  date_night: "date night",
  cheap_eats: "cheap eats",
  group_dinner: "group dinners",
  quick_lunch: "a quick lunch",
  drinks: "drinks",
};

export const ENGINE_LABELS: Record<EngineId, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };

const c = (r: RateWithCounts): Count => ({ count: r.count, of: r.of, rate: r.rate });
const cnt = (count: number, of: number): Count => ({ count, of, rate: of ? count / of : null });

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export interface BuildInput {
  roster: Roster;
  prompts: Prompt[];
  records: AnswerRecord[];
  answers: AuditAnswer[];
  engines: EngineId[];
  runs: number;
  mode: "fast" | "full";
  area: string;
  source: DashboardData["source"];
  place?: { category?: string; address?: string; rating?: number; reviews?: number };
}

export function buildDashboard(input: BuildInput): DashboardData {
  const { roster, prompts, records, answers } = input;
  const target = roster.target;
  const report = scoreVisibility(records, target);
  const scored = records.filter((r) => r.status === "ok");

  const ladder = report.ladder.map((l) => ({
    business_id: l.business_id,
    name: roster.nameOf(l.business_id),
    is_target: l.business_id === target.id,
    ...c(l),
  }));
  if (!ladder.some((l) => l.is_target)) {
    ladder.push({ business_id: target.id, name: target.name, is_target: true, ...cnt(0, scored.length) });
  }

  const promptById = new Map(prompts.map((p) => [p.id, p]));
  const byIntent = new Map<string, { n: number; of: number }>();
  const promptRows: DashboardData["prompts"] = [];
  for (const p of prompts) {
    const rs = scored.filter((r) => r.prompt === p.id);
    const named = rs.filter((r) => r.businesses_mentioned_in_order.includes(target.id)).length;
    const tally = new Map<string, number>();
    for (const r of rs) for (const id of new Set(r.businesses_mentioned_in_order)) if (id !== target.id) tally.set(id, (tally.get(id) ?? 0) + 1);
    const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    promptRows.push({
      id: p.id,
      text: p.text,
      intent: p.intent,
      split: p.split,
      target: cnt(named, rs.length),
      winner: top ? { business_id: top[0], name: roster.nameOf(top[0]), count: top[1] } : undefined,
    });
    const agg = byIntent.get(p.intent) ?? { n: 0, of: 0 };
    agg.n += named;
    agg.of += rs.length;
    byIntent.set(p.intent, agg);
  }

  const by_engine: DashboardData["visibility"]["by_engine"] = {};
  for (const [e, m] of Object.entries(report.by_engine)) by_engine[e as EngineId] = c(m!.mention);

  const answerViews: AnswerView[] = answers
    .filter((a): a is Extract<AuditAnswer, { ok: true }> => a.ok && !!a.text.trim())
    .map((a) => {
      const rec = records.find((r) => r.prompt === a.prompt_id && r.engine === a.engine && r.run === a.run)!;
      return {
        prompt_id: a.prompt_id,
        prompt: a.query,
        engine: a.engine,
        run: a.run,
        text: a.text,
        named_target: rec.businesses_mentioned_in_order.includes(target.id),
        named: rec.businesses_mentioned_in_order.map((id) => roster.nameOf(id)),
        citations: a.citations,
        places: a.places.map((pl) => pl.name),
      };
    })
    // Target-naming answers first, then one per prompt, so the screen shows variety.
    .sort((x, y) => Number(y.named_target) - Number(x.named_target) || x.run - y.run);
  const seenPrompt = new Set<string>();
  const answersShown = answerViews.filter((a) => {
    const k = `${a.prompt_id}:${a.engine}`;
    if (seenPrompt.has(k)) return false;
    seenPrompt.add(k);
    return true;
  });

  return {
    source: input.source,
    generated_at: new Date().toISOString(),
    mode: input.mode,
    area: input.area,
    business: {
      id: target.id,
      name: target.name,
      website: target.domains[0] ? `https://${target.domains[0]}` : undefined,
      ...input.place,
    },
    visibility: {
      headline_text: report.headline_text,
      mention: c(report.mention),
      citation: c(report.citation),
      average_rank: report.average_rank,
      share_of_voice: c(report.share_of_voice),
      by_engine,
      prompts: prompts.length,
      runs_per_prompt: input.runs,
      engines: input.engines,
      rows: report.rows,
    },
    // Top 12, but never without the business itself: a business named once, tied with
    // others, used to fall off and show "–" for its own place.
    ladder: ladder.slice(0, 12).some((l) => l.is_target) ? ladder.slice(0, 12) : [...ladder.slice(0, 11), ladder.find((l) => l.is_target)!],
    by_intent: [...byIntent.entries()].map(([intent, a]) => ({
      intent,
      label: INTENT_LABELS[intent] ?? intent.replace(/_/g, " "),
      ...cnt(a.n, a.of),
    })),
    prompts: promptRows,
    insights: buildInsights({ ...input, ladder, promptById, answerViews }),
    answers: answersShown,
  };
}

function buildInsights(
  x: BuildInput & {
    ladder: DashboardData["ladder"];
    promptById: Map<string, Prompt>;
    answerViews: AnswerView[];
  },
): Insight[] {
  const { roster, records, answers } = x;
  const target = roster.target;
  const scored = records.filter((r) => r.status === "ok");
  const out: Insight[] = [];
  const targetRow = x.ladder.find((l) => l.is_target)!;

  // 1. Intents where the business is never named.
  const intents = new Map<string, { named: number; of: number; rival: Map<string, number> }>();
  for (const r of scored) {
    const p = x.promptById.get(r.prompt);
    if (!p) continue;
    const agg = intents.get(p.intent) ?? { named: 0, of: 0, rival: new Map() };
    agg.of++;
    if (r.businesses_mentioned_in_order.includes(target.id)) agg.named++;
    for (const id of new Set(r.businesses_mentioned_in_order)) if (id !== target.id) agg.rival.set(id, (agg.rival.get(id) ?? 0) + 1);
    intents.set(p.intent, agg);
  }
  const missed = [...intents.entries()].filter(([, a]) => a.of > 0 && a.named === 0).sort((a, b) => b[1].of - a[1].of);
  if (missed.length) {
    const [intent, a] = missed[0]!;
    const rival = [...a.rival.entries()].sort((p, q) => q[1] - p[1])[0];
    const others = missed.slice(1).map(([i]) => INTENT_LABELS[i] ?? i);
    out.push({
      kind: "never_named",
      title: `AI never suggests you for ${INTENT_LABELS[intent] ?? intent}`,
      why:
        `In ${a.of} answers about ${INTENT_LABELS[intent] ?? intent}, you weren't named once` +
        (rival ? `; ${roster.nameOf(rival[0])} was named in ${rival[1]}.` : ".") +
        (others.length ? ` Same for ${others.join(", ")}.` : ""),
      action: "See which fixes would change that",
    });
  }

  // 2. The rival named most often, with what the cited pages say about them.
  const rival = x.ladder.find((l) => !l.is_target);
  if (rival && rival.count > targetRow.count) {
    const ratio = targetRow.count ? rival.count / targetRow.count : null;
    const rivalBiz = roster.get(rival.business_id);
    const names = rivalBiz ? [rivalBiz.name, ...rivalBiz.aliases] : [rival.name];
    const evidence: NonNullable<Insight["evidence"]> = [];
    for (const a of answers) {
      if (!a.ok) continue;
      for (const cit of a.citations) {
        if (!cit.snippet || evidence.some((e) => e.url === cit.url)) continue;
        if (sentenceNaming(cit.snippet, names)) evidence.push({ url: cit.url, title: cit.title, quote: cit.snippet });
      }
      if (evidence.length >= 3) break;
    }
    out.push({
      kind: "top_rival",
      title: ratio ? ratio >= 2 ? `${rival.name} is named ${Math.round(ratio)}x as often as you` : `${rival.name} is named more often than you` : `${rival.name} gets the recommendations you don't`,
      why: `${rival.name} appeared in ${rival.count} of ${rival.of} answers; you appeared in ${targetRow.count}.` + (evidence.length ? " Here is what the pages AI read say about them." : ""),
      evidence,
    });
  }

  // 3. Guides and lists cited in answers that left the business out.
  const lost = scored.filter((r) => !r.businesses_mentioned_in_order.includes(target.id));
  const hosts = new Map<string, { n: number; url: string; title?: string }>();
  for (const r of lost) {
    const a = answers.find((y) => y.ok && y.prompt_id === r.prompt && y.engine === r.engine && y.run === r.run);
    const seen = new Set<string>();
    for (const url of r.cited_urls) {
      if (urlBelongsTo(url, target)) continue;
      const h = hostOf(url);
      if (seen.has(h) || /google\.|maps\./.test(h)) continue;
      seen.add(h);
      const title = a && a.ok ? a.citations.find((cit) => cit.url === url)?.title : undefined;
      const cur = hosts.get(h) ?? { n: 0, url, title };
      cur.n++;
      hosts.set(h, cur);
    }
  }
  const topHosts = [...hosts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 3);
  if (topHosts.length && lost.length) {
    out.push({
      kind: "cited_lists",
      title: "The guides AI trusts don't mention you",
      why: `When you were left out, AI leaned on ${topHosts.map(([h, v]) => `${h} (${v.n} answers)`).join(", ")}.`,
      action: "Get listed, or ask the editor to take a look",
      evidence: topHosts.map(([, v]) => ({ url: v.url, title: v.title })),
    });
  }

  // 4. The business's own website as a source.
  const ownCited = scored.filter((r) => r.cited_urls.some((u) => urlBelongsTo(u, target))).length;
  if (scored.length && ownCited === 0) {
    out.push({
      kind: "own_site",
      title: "AI never cites your website",
      why: target.domains.length
        ? `None of ${scored.length} answers linked to ${target.domains[0]}. What AI knows about you comes from other sites.`
        : "We couldn't find your website on Google, so AI only knows you through other sites.",
      action: "Make your site easy for AI to read",
    });
  }

  // 5. A large gap between engines.
  const eng = x.engines.map((e) => {
    const rs = scored.filter((r) => r.engine === e);
    return { e, rate: rs.length ? rs.filter((r) => r.businesses_mentioned_in_order.includes(target.id)).length / rs.length : null };
  });
  if (eng.length === 2 && eng[0]!.rate !== null && eng[1]!.rate !== null && Math.abs(eng[0]!.rate - eng[1]!.rate) >= 0.2) {
    const [hi, lo] = eng[0]!.rate > eng[1]!.rate ? [eng[0]!, eng[1]!] : [eng[1]!, eng[0]!];
    out.push({
      kind: "engine_gap",
      title: `${ENGINE_LABELS[lo.e]} knows you less than ${ENGINE_LABELS[hi.e]}`,
      why: `You're named in ${Math.round(hi.rate! * 100)}% of ${ENGINE_LABELS[hi.e]} answers but ${Math.round(lo.rate! * 100)}% on ${ENGINE_LABELS[lo.e]}. They read different sources.`,
    });
  }
  return out;
}

import { countBusinessMentions } from "../scoring/score.js";
import type { AnswerRecord, Prompt } from "../shared/types.js";

type Question = Pick<Prompt, "id" | "text" | "intent">;

export interface RepeatAudit {
  id: string;
  prompts: Question[];
  records: AnswerRecord[];
}

export interface RepeatScope {
  area: string;
  training_pool: string;
  mention_definition: "text_only" | "exported_mentions";
  venue_ids: string[];
}

const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const distinctIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every(nonempty) && new Set(value).size === value.length;
const foldText = (text: string) => text.trim().toLowerCase().replace(/\s+/gu, " ");
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

function summarize(records: AnswerRecord[]) {
  const scored = records.filter(({ status }) => status === "ok");
  return { recorded: records.length, scorable: scored.length, mentions: countBusinessMentions(scored) };
}

export function forecastRepeat({ scope, exact, history, question_ids, venue_ids }: {
  scope: RepeatScope;
  exact: RepeatAudit;
  history: RepeatAudit[];
  question_ids?: string[];
  venue_ids?: string[];
}) {
  if (!nonempty(scope?.area) || !nonempty(scope.training_pool) || !distinctIds(scope.venue_ids) ||
      !["text_only", "exported_mentions"].includes(scope.mention_definition)) {
    throw new Error("Declare scope.area, scope.training_pool, scope.venue_ids and scope.mention_definition (text_only or exported_mentions)");
  }
  if (new Set(history.map(({ id }) => id)).size !== history.length) {
    throw new Error("Use each records file only once in history");
  }

  const byId = new Map<string, Question>();
  const byFoldedText = new Map<string, Question>();
  const historicalCaptures = new Set<string>();
  function readAudit(audit: RepeatAudit, historical: boolean) {
    if (!Array.isArray(audit.prompts) || !Array.isArray(audit.records)) {
      throw new Error(`Expected prompt and AnswerRecord arrays in ${audit.id}`);
    }
    const prompts = new Map<string, Question>();
    const texts = new Set<string>();
    for (const prompt of audit.prompts) {
      if (!nonempty(prompt?.id) || !nonempty(prompt.text) || !nonempty(prompt.intent) || prompts.has(prompt.id)) {
        throw new Error(`Provide distinct prompt IDs with nonempty text and intent in ${audit.id}`);
      }
      const previousId = byId.get(prompt.id);
      if (previousId && previousId.text !== prompt.text) throw new Error(`Prompt ID ${prompt.id} changed text across audits`);
      const foldedText = foldText(prompt.text);
      const previousText = byFoldedText.get(foldedText);
      if (previousText && (previousText.text !== prompt.text || previousText.intent !== prompt.intent)) {
        throw new Error(`Ambiguous prompt text or conflicting intent for ${prompt.id} across audit inputs`);
      }
      if (texts.has(prompt.text)) throw new Error(`Duplicate question text for ${prompt.id} in ${audit.id}`);
      texts.add(prompt.text);
      byId.set(prompt.id, prompt);
      byFoldedText.set(foldedText, prompt);
      prompts.set(prompt.id, prompt);
    }

    const byText = new Map<string, AnswerRecord[]>();
    const slots = new Set<string>();
    for (const row of audit.records) {
      if (row?.source !== "real" || !["google_ai_mode", "chatgpt"].includes(row.engine)) {
        throw new Error(`Expected real audit records with a recognized engine in ${audit.id}`);
      }
      if (row.engine !== "google_ai_mode") continue;
      const prompt = prompts.get(row.prompt);
      const capturedAt = nonempty(row.created_at) ? Date.parse(row.created_at) : NaN;
      if (!prompt || !Number.isSafeInteger(row.run) || row.run < 0 || !Number.isFinite(capturedAt) ||
          !["ok", "error", "no_answer"].includes(row.status) ||
          (row.status === "ok" && (!Array.isArray(row.businesses_mentioned_in_order) ||
            !row.businesses_mentioned_in_order.every(nonempty)))) {
        throw new Error(`Invalid Google audit row for ${row.prompt} in ${audit.id}`);
      }
      const slot = JSON.stringify([prompt.text, row.run]);
      const capture = JSON.stringify([slot, capturedAt]);
      if (slots.has(slot) || (historical && historicalCaptures.has(capture))) {
        throw new Error(`Duplicate Google observation for ${row.prompt}, run ${row.run}, in ${audit.id}`);
      }
      slots.add(slot);
      if (historical) historicalCaptures.add(capture);
      const records = byText.get(prompt.text) ?? [];
      records.push(row);
      byText.set(prompt.text, records);
    }
    if (audit.records.length && !byText.size) throw new Error(`No Google AI Mode rows in ${audit.id}`);
    return { prompts, byText };
  }

  const latest = readAudit(exact, false);
  const pool = new Map<string, AnswerRecord[]>();
  for (const audit of history) {
    for (const [question, records] of readAudit(audit, true).byText) {
      const previous = pool.get(question) ?? [];
      for (const row of records) previous.push(row);
      pool.set(question, previous);
    }
  }
  const historical = [...pool].map(([text, records]) => ({
    text, intent: byFoldedText.get(foldText(text))!.intent, ...summarize(records),
  }));
  const questions = question_ids === undefined ? [...latest.prompts.keys()] : question_ids;
  const venues = venue_ids === undefined ? scope.venue_ids : venue_ids;
  if (!distinctIds(questions) || questions.some((id) => !latest.prompts.has(id))) {
    throw new Error("Select distinct question_ids from the exact audit's prompts");
  }
  if (!distinctIds(venues) || venues.some((id) => !scope.venue_ids.includes(id))) {
    throw new Error("Select distinct venue_ids from scope.venue_ids");
  }

  const forecasts = questions.flatMap((id) => {
    const { text, intent } = latest.prompts.get(id)!;
    const last = summarize(latest.byText.get(text) ?? []);
    const others = historical.filter((q) => q.text !== text && q.scorable > 0);
    return venues.map((venue) => {
      const rates = others.map((q) => ({ intent: q.intent, rate: (q.mentions.get(venue) ?? 0) / q.scorable }));
      const overall = rates.map(({ rate }) => rate);
      const sameIntent = rates.filter((q) => q.intent === intent).map(({ rate }) => rate);
      // Same-intent question rates each count once, plus one vote for the all-intent mean.
      const prior = overall.length ? {
        probability: mean([mean(overall), ...sameIntent]),
        other_questions: overall.length,
        same_intent_questions: sameIntent.length,
        pseudo_answers: 2,
      } : null;
      const mentions = last.mentions.get(venue) ?? 0;
      return {
        question_id: id, text, intent, venue_id: venue,
        exact: { recorded: last.recorded, scorable: last.scorable, mentions },
        prior,
        status: prior === null ? "insufficient_data" : last.scorable ? "repeat_forecast" : "history_only",
        reason: prior === null ? "no_other_scorable_questions" : last.scorable ? null : "no_scorable_exact_answers",
        probability: prior === null ? null : (mentions + 2 * prior.probability) / (last.scorable + 2),
      };
    });
  });
  return {
    engine: "google_ai_mode",
    scope,
    event: scope.mention_definition === "text_only"
      ? "Text mention in one future scorable answer under unchanged conditions"
      : "Exported mention in one future scorable answer under unchanged conditions (may include place cards)",
    forecasts,
  };
}

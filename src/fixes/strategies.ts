/**
 * Rewrite strategies (2b). One strategy per rewrite, applied only to sources the
 * owner controls: their own site, Google Business Profile and Yelp (Kian's
 * answer 1). Best-of lists and press are never "fixes"; see diagnosis.ts for
 * labelled what-ifs.
 *
 * Non-manipulative only: content improvement, authoritative tone, answer-first
 * FAQ, structured data. No made-up quotes, reviews or statistics; every rewrite
 * goes through factCheckRewrite() before it is tested.
 *
 * Two strategies are templates built from the fact sheet and need no model.
 * The other two need an LLM, passed in as `LlmRewriter`, so the provider and
 * key stay a team decision.
 */
import { DAYS, dayName, formatAddress, formatHours, formatTime, type FactSheet } from "../accuracy/factsheet.js";
import type { Snapshot, SnapshotKind } from "../shared/types.js";
import { factCheckRewrite, type RemovedClaim } from "./factcheck.js";
import { jsonLdScriptTag, restaurantJsonLd } from "./jsonld.js";

export type FixTarget = Extract<SnapshotKind, "own_site" | "google_business_profile" | "yelp">;
export const FIX_TARGETS: FixTarget[] = ["own_site", "google_business_profile", "yelp"];
export const isFixTarget = (k: SnapshotKind): k is FixTarget => (FIX_TARGETS as SnapshotKind[]).includes(k);

export type StrategyId = "answer_first_faq" | "structured_data" | "content_improvement" | "authoritative_tone";

export interface StrategyInput {
  snapshot: Snapshot;
  sheet: FactSheet;
}

export type LlmRewriter = (prompt: { system: string; user: string }) => Promise<string>;

export interface RewriteStrategy {
  id: StrategyId;
  label: string;
  description: string;
  targets: FixTarget[];
  needsLlm: boolean;
  template?: (input: StrategyInput) => string;
  prompt?: (input: StrategyInput) => { system: string; user: string };
}

/** Fast mode tests 3 rewrites (Kian's call budget); full runs test all 4. */
export const FAST_MODE_STRATEGIES: StrategyId[] = ["answer_first_faq", "structured_data", "content_improvement"];

// ---------- templates ----------

function hoursLines(sheet: FactSheet): string[] {
  return DAYS.map((d) => `- ${dayName(d)}: ${formatHours(sheet.facts.hours[d])}`);
}

/** One plain sentence that answers "what and where" first, as engines quote it. */
export function leadSentence(sheet: FactSheet): string {
  const kind = sheet.cuisine ? `a ${sheet.cuisine.toLowerCase()} restaurant` : "a restaurant";
  return `${sheet.name} is ${kind} at ${formatAddress(sheet.facts.address)} in ${sheet.area_name}.`;
}

export function faqBlock(sheet: FactSheet): string {
  const f = sheet.facts;
  const n = sheet.name;
  const fri = f.hours.fri;
  const reservations = f.reservations.accepts
    ? `Yes. Book through ${f.reservations.channels.map(channelName).join(" or ")}.`
    : "No, it is walk-in only.";
  return [
    "## Frequently asked questions",
    "",
    `### Where is ${n}?`,
    `${formatAddress(f.address)}, in ${sheet.area_name}. Phone: ${f.phone}.`,
    "",
    `### What are ${n}'s hours?`,
    ...hoursLines(sheet),
    "",
    `### How late is ${n} open on Friday?`,
    fri.closed ? "It is closed on Fridays." : `Until ${formatTime(fri.close)}.`,
    "",
    `### Does ${n} take reservations?`,
    reservations,
    "",
    `### How much does a meal at ${n} cost?`,
    `Most main courses are $${f.price.typical_main_usd[0]} to $${f.price.typical_main_usd[1]}.`,
    "",
    `### Does ${n} have vegetarian options?`,
    f.menu.vegetarian_options ? "Yes, the menu has vegetarian options." : "No, the menu has no dedicated vegetarian options.",
    "",
    `### Is ${n} wheelchair accessible?`,
    f.accessibility.wheelchair ? "Yes, it is wheelchair accessible." : "No, it is not wheelchair accessible.",
  ].join("\n");
}

const CHANNEL_NAMES: Record<string, string> = {
  phone: "phone", resy: "Resy", opentable: "OpenTable", tock: "Tock", website: "the website", sevenrooms: "SevenRooms",
};
const channelName = (c: string) => CHANNEL_NAMES[c] ?? c;

/** Put the lead sentence and FAQ right after the page's first heading (or at the top). */
function insertAfterTitle(markdown: string, block: string): string {
  const lines = markdown.split("\n");
  const i = lines.findIndex((l) => /^#\s/.test(l));
  if (i < 0) return `${block}\n\n${markdown}`;
  return [...lines.slice(0, i + 1), "", block, "", ...lines.slice(i + 1)].join("\n");
}

// ---------- strategies ----------

const RULES = [
  "Use only facts from the FACT SHEET or the ORIGINAL PAGE. Do not invent anything.",
  "No quotes, reviews, awards, rankings, statistics or percentages unless the original page already has them, word for word.",
  "No keyword stuffing and no lists of neighbourhoods or search phrases.",
  "Keep the owner's voice. Return only the rewritten page as Markdown.",
].join("\n- ");

function factSheetForPrompt(sheet: FactSheet): string {
  const f = sheet.facts;
  return [
    `Name: ${sheet.name}`,
    `Area: ${sheet.area_name}`,
    sheet.cuisine ? `Cuisine: ${sheet.cuisine}` : "",
    `Address: ${formatAddress(f.address)}`,
    `Phone: ${f.phone}`,
    "Hours:",
    ...hoursLines(sheet),
    `Typical main course: $${f.price.typical_main_usd[0]}-$${f.price.typical_main_usd[1]}`,
    `Reservations: ${f.reservations.accepts ? `yes (${f.reservations.channels.map(channelName).join(", ")})` : "no"}`,
    `Vegetarian options: ${f.menu.vegetarian_options ? "yes" : "no"}`,
    `Wheelchair accessible: ${f.accessibility.wheelchair ? "yes" : "no"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const llmPrompt =
  (goal: string) =>
  ({ snapshot, sheet }: StrategyInput) => ({
    system: `You rewrite a local restaurant's ${targetName(snapshot.kind)} text so AI assistants describe it accurately.\nGoal: ${goal}\nRules:\n- ${RULES}${limitNote(snapshot.kind)}`,
    user: `FACT SHEET\n${factSheetForPrompt(sheet)}\n\nORIGINAL PAGE\n${snapshot.markdown}`,
  });

function targetName(kind: SnapshotKind): string {
  return kind === "google_business_profile" ? "Google Business Profile description" : kind === "yelp" ? "Yelp business description" : "website page";
}
function limitNote(kind: SnapshotKind): string {
  return kind === "google_business_profile" ? "\n- Google Business Profile descriptions are at most 750 characters." : "";
}

export const STRATEGIES: Record<StrategyId, RewriteStrategy> = {
  answer_first_faq: {
    id: "answer_first_faq",
    label: "Answer-first FAQ",
    description: "Opens with one sentence saying what and where the business is, then answers the questions customers ask, all from the fact sheet.",
    targets: ["own_site"],
    needsLlm: false,
    template: ({ snapshot, sheet }) => insertAfterTitle(snapshot.markdown, `${leadSentence(sheet)}\n\n${faqBlock(sheet)}`),
  },
  structured_data: {
    id: "structured_data",
    label: "Structured data",
    description: "Adds schema.org Restaurant data (hours, address, phone, price, reservations) built from the fact sheet.",
    targets: ["own_site"],
    needsLlm: false,
    template: ({ snapshot, sheet }) =>
      `${snapshot.markdown.trimEnd()}\n\n\`\`\`html\n${jsonLdScriptTag(restaurantJsonLd(sheet))}\n\`\`\`\n`,
  },
  content_improvement: {
    id: "content_improvement",
    label: "Content improvement",
    description: "Fills gaps: states hours, location, price and what the place is known for in plain sentences, using only confirmed facts.",
    targets: ["own_site", "google_business_profile", "yelp"],
    needsLlm: true,
    prompt: llmPrompt(
      "Make the page complete and specific: what the place is, where, when it is open, typical prices, reservations, dietary and accessibility facts. Fill gaps the original leaves.",
    ),
  },
  authoritative_tone: {
    id: "authoritative_tone",
    label: "Authoritative tone",
    description: "Rewrites in a clear, confident, factual voice without adding claims.",
    targets: ["own_site", "google_business_profile", "yelp"],
    needsLlm: true,
    prompt: llmPrompt(
      "Rewrite in a clear, confident, factual voice, as an authoritative reference would describe the business. Do not add new claims.",
    ),
  },
};

export interface Rewrite {
  strategy: StrategyId;
  snapshot_id: string;
  target: FixTarget;
  markdown: string;
  /** Sentences the fact-check removed, shown to the owner. */
  removed: RemovedClaim[];
}

/** Strategies to run: fast mode's 3, or all 4; LLM strategies only when a rewriter is given. */
export function pickStrategies(opts: { fast: boolean; hasLlm: boolean }): RewriteStrategy[] {
  const ids = opts.fast ? FAST_MODE_STRATEGIES : (Object.keys(STRATEGIES) as StrategyId[]);
  return ids.map((id) => STRATEGIES[id]).filter((s) => opts.hasLlm || !s.needsLlm);
}

/** Produce one fact-checked rewrite of one snapshot. */
export async function generateRewrite(
  strategy: RewriteStrategy,
  input: StrategyInput,
  llm?: LlmRewriter,
): Promise<Rewrite> {
  const kind = input.snapshot.kind;
  if (!isFixTarget(kind)) throw new Error(`Fixes only edit own_site, Google Business Profile or Yelp, not ${kind}`);
  if (!strategy.targets.includes(kind)) throw new Error(`${strategy.id} does not apply to ${kind}`);

  let draft: string;
  if (strategy.template) draft = strategy.template(input);
  else if (strategy.prompt && llm) draft = await llm(strategy.prompt(input));
  else throw new Error(`${strategy.id} needs an LLM rewriter`);

  const checked = factCheckRewrite(draft, input.sheet, input.snapshot.markdown);
  let markdown = checked.text;
  if (kind === "google_business_profile") markdown = clip(markdown, 750);
  return { strategy: strategy.id, snapshot_id: input.snapshot.id, target: kind, markdown, removed: checked.removed };
}

/** Cut at the last full sentence within `max` characters. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return end > 0 ? cut.slice(0, end + 1) : cut;
}

// ---------- paste-ready output ----------

export interface FixPackage {
  strategy: StrategyId;
  target: FixTarget;
  /** Where the owner pastes it, in plain words. */
  where: string;
  paste_text: string;
  /** Website only: the JSON-LD <script> tag for the page's <head>. */
  json_ld_tag?: string;
}

const WHERE: Record<FixTarget, string> = {
  own_site: "Your website: replace the page text, and paste the structured data into the page's <head>.",
  google_business_profile: "Google Business Profile: Edit profile > Business information > Description.",
  yelp: "Yelp for Business: Business information > About the business > Specialties.",
};

/** Turn an approved rewrite into exact text the owner can apply today. */
export function buildFixPackage(rewrite: Rewrite, sheet: FactSheet): FixPackage {
  const fence = /```html\n([\s\S]*?)\n```\n?/;
  const m = fence.exec(rewrite.markdown);
  return {
    strategy: rewrite.strategy,
    target: rewrite.target,
    where: WHERE[rewrite.target],
    paste_text: rewrite.markdown.replace(fence, "").trim(),
    ...(rewrite.target === "own_site" ? { json_ld_tag: m?.[1] ?? jsonLdScriptTag(restaurantJsonLd(sheet)) } : {}),
  };
}

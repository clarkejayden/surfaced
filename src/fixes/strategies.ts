/**
 * Rewrite strategies (2b). One strategy per rewrite, applied only to sources the
 * owner controls: for a restaurant or bar, its own site, Google Business Profile
 * and Yelp (Kian's answer 1); for an online service, its own site only. Best-of lists and press are never "fixes"; see diagnosis.ts for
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
import {
  DAYS,
  dayName,
  formatAddress,
  formatHours,
  formatTime,
  normalizeDomain,
  type FactSheet,
  type OnlineServiceFactSheet,
  type RestaurantFactSheet,
} from "../accuracy/factsheet.js";
import type { Snapshot, SnapshotKind } from "../shared/types.js";
import { factCheckRewrite, type RemovedClaim } from "./factcheck.js";
import { businessJsonLd, eventJsonLd, jsonLdScriptTag, type ListedEvent } from "./jsonld.js";

export type FixTarget = Extract<SnapshotKind, "own_site" | "google_business_profile" | "yelp">;
export const FIX_TARGETS: FixTarget[] = ["own_site", "google_business_profile", "yelp"];
export const isFixTarget = (k: SnapshotKind): k is FixTarget => (FIX_TARGETS as SnapshotKind[]).includes(k);

/** Pages the owner can change, by business type. */
export function fixTargetsFor(sheet: FactSheet): FixTarget[] {
  return sheet.type === "restaurant_bar" ? FIX_TARGETS : ["own_site"];
}

export type StrategyId = "answer_first_faq" | "structured_data" | "content_improvement" | "authoritative_tone";

export interface StrategyInput {
  snapshot: Snapshot;
  sheet: FactSheet;
  /** Online services: events the owner supplies, marked up as schema.org Event. */
  events?: ListedEvent[];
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

function hoursLines(sheet: RestaurantFactSheet): string[] {
  return DAYS.map((d) => `- ${dayName(d)}: ${formatHours(sheet.facts.hours[d])}`);
}

/** One plain sentence that answers "what and where" first, as engines quote it. */
const VENUE_WORDS = /\b(?:restaurant|bistro|brasserie|bar|caf[eé]|tavern|pub|diner|steakhouse|trattoria|pizzeria|eatery|lounge|grill)\b/i;

/** "French bistro" stays as written; "Italian" becomes "Italian restaurant". */
function venuePhrase(cuisine: string): string {
  return VENUE_WORDS.test(cuisine) ? cuisine : `${cuisine} restaurant`;
}
const withArticle = (phrase: string) => `${/^[aeiou]/i.test(phrase) ? "an" : "a"} ${phrase}`;

export function leadSentence(sheet: FactSheet): string {
  if (sheet.type === "online_service") {
    const status = sheet.facts.official
      ? `It is an official ${sheet.affiliation} service.`
      : `It is independent and is not an official ${sheet.affiliation} service.`;
    return `${sheet.name} (${normalizeDomain(sheet.facts.website)}) is ${sheet.description.replace(/\.$/, "")}. ${status}`;
  }
  const kind = sheet.cuisine ? withArticle(venuePhrase(sheet.cuisine)) : "a restaurant";
  return `${sheet.name} is ${kind} at ${formatAddress(sheet.facts.address)} in ${sheet.area_name}.`;
}

export function faqBlock(sheet: FactSheet): string {
  return sheet.type === "restaurant_bar" ? restaurantFaq(sheet) : onlineServiceFaq(sheet);
}

const SIGNUP_NAMES: Record<string, string> = {
  university_email: "your university email", google: "a Google account", website: "the website's sign-up page", app: "the mobile app",
};

function onlineServiceFaq(sheet: OnlineServiceFactSheet): string {
  const f = sheet.facts;
  const n = sheet.name;
  const yn = (b: boolean, yes: string, no: string) => (b ? yes : no);
  return [
    "## Frequently asked questions",
    "",
    `### What is ${n}?`,
    `${n} is ${sheet.description.replace(/\.$/, "")}. The website is ${normalizeDomain(f.website)}.`,
    "",
    `### Is ${n} an official ${sheet.affiliation} service?`,
    yn(f.official, `Yes, ${n} is an official ${sheet.affiliation} service.`, `No. ${n} is independent and is not run by ${sheet.affiliation}.`),
    "",
    `### Is ${n} free?`,
    yn(f.free, `Yes, ${n} is free to use.`, `No, ${n} is not free.`),
    "",
    `### How do I sign up for ${n}?`,
    `Sign up with ${f.signup.channels.map((c) => SIGNUP_NAMES[c] ?? c).join(" or ")}.`,
    "",
    `### Does ${n} show club application deadlines?`,
    yn(f.lists_deadlines, "Yes, it shows application deadlines and timelines for clubs.", "No, it does not track application deadlines."),
    "",
    `### Does ${n} list events?`,
    yn(f.lists_events, "Yes, it lists student organization events.", "No, it does not list events."),
    "",
    `### Is there a ${n} mobile app?`,
    // "Not yet", not "website only": a service with no app may have one on the way.
    yn(f.mobile_app, `Yes, ${n} has a mobile app.`, `Not yet. ${n} works in any web browser.`),
    "",
    `### How do I contact ${n}?`,
    `Email ${f.contact_email}.`,
  ].join("\n");
}

function restaurantFaq(sheet: RestaurantFactSheet): string {
  return ["## Frequently asked questions", ...Object.values(restaurantFaqEntries(sheet)).map(entry => entry.text)].join("\n\n");
}

export function restaurantFaqEntries(sheet: RestaurantFactSheet) {
  const { facts: f, name: n } = sheet;
  const fri = f.hours.fri;
  const reservations = f.reservations.accepts
    ? `Yes. Book through ${f.reservations.channels.map(channelName).join(" or ")}.`
    : "No, it is walk-in only.";
  const entry = (topic: string, question: string, answer: string) => ({ topic, text: `### ${question}\n${answer}` });
  return {
    address: entry("location", `Where is ${n}?`, `${formatAddress(f.address)}, in ${sheet.area_name}. Phone: ${f.phone}.`),
    hours: entry("opening hours", `What are ${n}'s hours?`, hoursLines(sheet).join("\n")),
    friday: entry("Friday closing time", `How late is ${n} open on Friday?`, fri.closed ? "It is closed on Fridays." : `Until ${formatTime(fri.close)}.`),
    reservations: entry("reservations", `Does ${n} take reservations?`, reservations),
    price: entry("prices", `How much does a meal at ${n} cost?`, `Most main courses are $${f.price.typical_main_usd[0]} to $${f.price.typical_main_usd[1]}.`),
    vegetarian: entry("vegetarian options", `Does ${n} have vegetarian options?`, f.menu.vegetarian_options ? "Yes, the menu has vegetarian options." : "No, the menu has no dedicated vegetarian options."),
    accessibility: entry("wheelchair access", `Is ${n} wheelchair accessible?`, f.accessibility.wheelchair ? "Yes, it is wheelchair accessible." : "No, it is not wheelchair accessible."),
  };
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
  "Put the key facts (what, where, hours or how to join) in the first paragraph, and keep the page about as long as the original.",
].join("\n- ");

function factSheetForPrompt(sheet: FactSheet): string {
  if (sheet.type === "online_service") {
    const f = sheet.facts;
    return [
      `Name: ${sheet.name}`,
      `What it is: ${sheet.description}`,
      `Website: ${normalizeDomain(f.website)}`,
      `Official ${sheet.affiliation} service: ${f.official ? "yes" : "no (independent)"}`,
      `Free: ${f.free ? "yes" : "no"}`,
      `Sign up with: ${f.signup.channels.map((c) => SIGNUP_NAMES[c] ?? c).join(", ")}`,
      `Shows club application deadlines: ${f.lists_deadlines ? "yes" : "no"}`,
      `Lists events: ${f.lists_events ? "yes" : "no"}`,
      `Mobile app: ${f.mobile_app ? "yes" : "no"}`,
      `Contact: ${f.contact_email}`,
    ].join("\n");
  }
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
    system: `You rewrite ${sheet.type === "restaurant_bar" ? "a local restaurant's or bar's" : "an online service's"} ${targetName(snapshot.kind)} text so AI assistants describe it accurately.\nGoal: ${goal}\nRules:\n- ${RULES}${limitNote(snapshot.kind)}`,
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
    template: ({ snapshot, sheet, events }) => {
      const tags = [businessJsonLd(sheet), ...(sheet.type === "online_service" ? (events ?? []).map(eventJsonLd) : [])]
        .map(jsonLdScriptTag)
        .join("\n");
      // Near the top, not appended: 2a fixes each page's text budget from the baseline,
      // so anything added at the end of a long page can be clipped away.
      return insertAfterTitle(snapshot.markdown, `\`\`\`html\n${tags}\n\`\`\``);
    },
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
  /** Non-blocking notes, e.g. the rewrite grew enough that 2a's page budget may clip it. */
  warnings: string[];
}

/** A rewrite longer than this multiple of the original gets a clipping warning. */
export const MAX_GROWTH = 1.25;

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
  if (!isFixTarget(kind) || !fixTargetsFor(input.sheet).includes(kind)) {
    throw new Error(`Fixes only edit pages the owner controls (${fixTargetsFor(input.sheet).join(", ")}), not ${kind}`);
  }
  if (!strategy.targets.includes(kind)) throw new Error(`${strategy.id} does not apply to ${kind}`);

  let draft: string;
  if (strategy.template) draft = strategy.template(input);
  else if (strategy.prompt && llm) draft = await llm(strategy.prompt(input));
  else throw new Error(`${strategy.id} needs an LLM rewriter`);

  const checked = factCheckRewrite(draft, input.sheet, input.snapshot.markdown);
  let markdown = checked.text;
  if (kind === "google_business_profile") markdown = clip(markdown, 750);
  const warnings: string[] = [];
  const before = input.snapshot.markdown.length;
  // Template strategies insert their block right after the title, so a budget cut
  // removes the original's tail, never the fix: no warning for them.
  if (!strategy.template && before > 0 && markdown.length > before * MAX_GROWTH) {
    warnings.push(
      `Rewrite is ${(markdown.length / before).toFixed(2)}x the original length: 2a's per-page budget (fixed from the baseline) may clip the end, so check the edit is not flagged as clipped`,
    );
  }
  return { strategy: strategy.id, snapshot_id: input.snapshot.id, target: kind, markdown, removed: checked.removed, warnings };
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
    paste_text: rewrite.markdown.replace(fence, "").replace(/\n{3,}/g, "\n\n").trim(),
    ...(rewrite.target === "own_site" ? { json_ld_tag: m?.[1] ?? jsonLdScriptTag(businessJsonLd(sheet)) } : {}),
  };
}

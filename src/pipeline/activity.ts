/**
 * Live activity: what a run streams while it works, so the owner sees real
 * findings (who AI named, which sites it cited, the sentence it said) during
 * the two minutes instead of a bare progress bar. Rides in ProgressEvent.data.
 *
 * Every field is evidence from the run itself: names come from the answer,
 * sources from its citations, `quote` is a sentence the engine wrote.
 */
import type { AccuracyLabel, EngineId } from "../shared/types.js";
import type { CompetitorMap } from "./geo.js";
import type { GoogleReview } from "../engines/google-places.js";

export interface ActivitySource {
  domain: string;
  title?: string;
}

export type Activity =
  | { kind: "found"; name: string; address?: string; rating?: number; reviews?: number; category?: string }
  /** The business and its nearby rivals placed on a map (arrives while the check runs). */
  | ({ kind: "map" } & CompetitorMap)
  /** The business's Google reviews (as Google shares them, with the reviewer's name). */
  | { kind: "reviews"; rating?: number; count?: number; maps_url?: string; reviews: GoogleReview[]; /** Made-up, on the sample run. */ sample?: boolean }
  /** The questions written for this business (by the agent that identified it), before AI is asked them. */
  | { kind: "questions"; area?: string; items: string[]; /** The business's saved questions, asked again so checks compare. */ reused?: boolean }
  /** The business's photos on Google. */
  | { kind: "photos"; urls: string[] }
  | { kind: "rivals"; names: string[]; total: number }
  | { kind: "page"; url: string; ok: boolean; words?: number }
  | { kind: "screenshot"; url: string; image: string; /** e.g. "Before", "After (preview)" (the Apply agent). */ label?: string }
  | { kind: "plan"; total: number; engines: EngineId[] }
  | {
      kind: "answer";
      engine: EngineId;
      query: string;
      /** Kept at the top level: older clients read it to count answers. */
      named_target: boolean;
      /** Business names in the order the answer gives them (target included), capped. */
      named: string[];
      more_named: number;
      sources: ActivitySource[];
      more_sources: number;
      /** One sentence from the answer: the one naming the target, else the first naming anyone. */
      quote?: string;
      done: number;
      of: number;
    }
  | { kind: "missed"; engine: EngineId; query: string; done: number; of: number }
  | {
      /** A fact AI was asked about the business, scored against the owner's confirmed facts. */
      kind: "fact";
      question_id: string;
      /** In the owner's words, e.g. "Friday closing time". */
      fact: string;
      question: string;
      engine: EngineId;
      label: AccuracyLabel;
      label_text: string;
      /** What AI said, when a value could be read from the answer. */
      said: string | null;
      /** The confirmed fact. */
      truth: string;
    }
  /** The agent that identifies the business, at work: a lookup, a page read, a decision. */
  | { kind: "agent"; action: "search" | "read" | "note" | "edit"; text: string; looking_for?: string; additions?: number; deletions?: number }
  /** The Apply agent opened a pull request on the owner's repo. */
  | { kind: "pr"; url: string; number: number; title: string; files: string[] }
  /** The Apply agent needs the owner to connect an account: show a Connect button for this URL. */
  | { kind: "connect"; provider: "github"; url: string }
  | { kind: "connected"; provider: "github"; login?: string }
  /** The agent needs the owner: the check waits until they answer (POST /api/runs/:id/answer). */
  | { kind: "question"; id: string; title: string; description?: string; options: QuestionOption[] }
  | { kind: "answered"; id: string; label: string };

export interface QuestionOption {
  value: string;
  label: string;
  description?: string;
}

const NAMES_SHOWN = 5;
const SOURCES_SHOWN = 4;

export function domainOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/** Unique cited domains, in citation order. */
export function sourcesOf(citations: Array<{ url: string; title?: string }>): ActivitySource[] {
  const seen = new Map<string, ActivitySource>();
  for (const c of citations) {
    const domain = domainOf(c.url);
    if (domain && !seen.has(domain)) seen.set(domain, { domain, title: c.title });
  }
  return [...seen.values()];
}

/** Markdown to plain sentences: drop links, emphasis, headings and list marks. */
function sentences(markdown: string): string[] {
  const plain = markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*[-•\d.]+\s+/gm, "")
    .replace(/\s+/g, " ");
  return plain.match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()) ?? (plain.trim() ? [plain.trim()] : []);
}

/** The sentence that proves the result: names the target if it can, else the first business named. */
export function pickQuote(text: string, target: string, others: string[], max = 220): string | undefined {
  const all = sentences(text);
  const has = (s: string, n: string) => s.toLowerCase().includes(n.toLowerCase());
  const hit = all.find((s) => has(s, target)) ?? all.find((s) => others.some((n) => has(s, n)));
  if (!hit) return undefined;
  return hit.length > max ? `${hit.slice(0, max - 1).trimEnd()}…` : hit;
}

export function answerActivity(input: {
  engine: EngineId;
  query: string;
  text: string;
  citations: Array<{ url: string; title?: string }>;
  named: string[];
  target: string;
  done: number;
  of: number;
}): Activity {
  const sources = sourcesOf(input.citations);
  const others = input.named.filter((n) => n !== input.target);
  return {
    kind: "answer",
    engine: input.engine,
    query: input.query,
    named_target: input.named.includes(input.target),
    named: input.named.slice(0, NAMES_SHOWN),
    more_named: Math.max(0, input.named.length - NAMES_SHOWN),
    sources: sources.slice(0, SOURCES_SHOWN),
    more_sources: Math.max(0, sources.length - SOURCES_SHOWN),
    quote: pickQuote(input.text, input.target, others),
    done: input.done,
    of: input.of,
  };
}

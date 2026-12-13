/**
 * Why didn't it improve? When a re-check shows no gain (or any time the owner
 * asks), an agent looks at the questions where AI still doesn't name the
 * business, who it names instead, and the pages AI cited to say so. It reads
 * a few of those pages, then sorts every source by how much the owner can do
 * about it, and says so plainly:
 *
 *   yours         the business's own site, listing or social pages: change them.
 *   reachable     guides, review and listing sites: pitch them, claim the
 *                 listing, earn reviews. Not the owner's to edit, but within reach.
 *   out_of_reach  competitors' own sites, news and editorial pieces, forums:
 *                 nothing to change there; say so and look elsewhere.
 *
 * Plain code sorts the sources it can tell apart on its own (the owner's
 * domain, well-known guide and review sites) before Claude sees anything.
 * Without a Claude key the same sorting gives a shorter report.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { fetchMarkdown } from "../engines/string.js";
import type { Activity } from "./activity.js";
import type { MessagesClient } from "./identify.js";

export type SourceKind = "yours" | "reachable" | "out_of_reach";

export interface DiagnoseInput {
  business: { name: string; website?: string; domains: string[] };
  area: string;
  answers: Array<{ prompt_id: string; prompt: string; named_target: boolean; named: string[]; citations: Array<{ url: string; title?: string }> }>;
  /** From a re-check that showed no gain: before and after, out of the questions asked in both. */
  recheck?: { before: number; after: number; questions: number };
}

export interface DiagnosedSource {
  url: string;
  domain: string;
  kind: SourceKind;
  /** Does the page mention the business? Null when we didn't read it. */
  mentions_you: boolean | null;
  note: string;
}

export interface Diagnosis {
  summary: string;
  /** Questions AI still doesn't name you for, who it names and the pages it leaned on. */
  questions: Array<{ question: string; picked: string[]; sources: DiagnosedSource[] }>;
  /** Plainly: what can't be fixed, and why. */
  cant_fix: string[];
  actions: Array<{ action: string; where: string; why: string; kind: SourceKind }>;
  /** Questions where the business is closest to being named (worth working on first). */
  closest: string[];
  /** Written by the agent, or by plain code when Claude isn't available. */
  by: "agent" | "rules";
}

// ---------- sorting sources (plain code) ----------

/** Guides, review and listing sites: not the owner's, but they can pitch, claim or earn reviews there. */
const REACHABLE = [
  "yelp.com", "tripadvisor.com", "theinfatuation.com", "eater.com", "timeout.com", "opentable.com", "resy.com", "exploretock.com",
  "guide.michelin.com", "michelin.com", "zagat.com", "foursquare.com", "secretnyc.co", "thrillist.com", "grubstreet.com", "nymag.com",
  "infatuation.com", "happycow.net", "doordash.com", "ubereats.com", "grubhub.com", "seamless.com",
  "tiktok.com", "instagram.com", "facebook.com", "beli.app", "sevenrooms.com", "viator.com", "getyourguide.com", "eventbrite.com", "classpass.com",
];
/** Places nobody can edit or pitch their way into. */
const OUT_OF_REACH = ["reddit.com", "wikipedia.org", "quora.com", "nytimes.com", "newyorker.com", "youtube.com"];

export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
/** Links to Google's own search or Maps pages (AI Mode cites them), not a site anyone runs. */
export const isGoogleItself = (u: string) => /^(?:[a-z]+\.)?google\.[a-z.]+$/.test(hostOf(u));
const under = (host: string, list: string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));

/** What we can tell about a source without reading it; null when it takes judgement (another business's site, a blog). */
export function presort(url: string, business: DiagnoseInput["business"]): SourceKind | null {
  const host = hostOf(url);
  if (!host) return null;
  const own = [...business.domains, ...(business.website ? [hostOf(business.website)] : [])].filter(Boolean);
  if (under(host, own)) return "yours";
  if (under(host, OUT_OF_REACH)) return "out_of_reach";
  if (under(host, REACHABLE)) return "reachable";
  return null;
}

/** The questions where AI mostly doesn't name the business, with who it names and every page it cited. */
export function missedQuestions(input: DiagnoseInput) {
  const by = new Map<string, { question: string; yes: number; all: number; picked: Map<string, number>; urls: Map<string, string | undefined> }>();
  for (const a of input.answers) {
    const q = by.get(a.prompt_id) ?? { question: a.prompt, yes: 0, all: 0, picked: new Map(), urls: new Map() };
    q.all++;
    if (a.named_target) q.yes++;
    for (const n of a.named) if (n !== input.business.name) q.picked.set(n, (q.picked.get(n) ?? 0) + 1);
    // Google's own search and Maps links aren't sources anyone can pitch or edit: left out.
    for (const c of a.citations) if (!q.urls.has(c.url) && !isGoogleItself(c.url)) q.urls.set(c.url, c.title);
    by.set(a.prompt_id, q);
  }
  return [...by.values()]
    .filter((q) => q.yes * 2 <= q.all)
    .map((q) => ({
      question: q.question,
      share: q.all ? q.yes / q.all : 0,
      picked: [...q.picked].sort((x, y) => y[1] - x[1]).map(([n]) => n).slice(0, 5),
      urls: [...q.urls].map(([url, title]) => ({ url, title })).slice(0, 8),
    }));
}

// ---------- without Claude: the same sorting, shorter ----------

export function rulesDiagnosis(input: DiagnoseInput): Diagnosis {
  const missed = missedQuestions(input);
  const questions = missed.map((q) => ({
    question: q.question,
    picked: q.picked,
    sources: q.urls.map(({ url }) => ({ url, domain: hostOf(url), kind: presort(url, input.business) ?? "out_of_reach", mentions_you: null, note: "" })),
  }));
  const all = questions.flatMap((q) => q.sources);
  const count = (k: SourceKind) => new Set(all.filter((s) => s.kind === k).map((s) => s.domain)).size;
  const reachable = [...new Set(all.filter((s) => s.kind === "reachable").map((s) => s.domain))].slice(0, 4);
  return {
    summary: missed.length
      ? `AI still leaves you out of ${missed.length} question${missed.length === 1 ? "" : "s"}. It leans on ${count("reachable")} guide or review site${count("reachable") === 1 ? "" : "s"} you could get onto, ${count("yours")} page${count("yours") === 1 ? "" : "s"} of your own, and ${count("out_of_reach")} you can't change.`
      : "AI names you for most questions; there's no gap to explain.",
    questions,
    cant_fix: count("out_of_reach") ? ["Other businesses' own sites, news pieces and forums shape some answers. Nobody can edit those; work on the sources you can reach instead."] : [],
    actions: reachable.map((d) => ({ action: `Get onto ${d}`, where: d, why: "AI cites it for questions you're missing.", kind: "reachable" as const })),
    closest: [...missed].sort((a, b) => b.share - a.share).slice(0, 3).map((q) => q.question),
    by: "rules",
  };
}

// ---------- the agent ----------

const SYSTEM = `You explain to a local business owner why AI assistants (Google AI Mode, ChatGPT) still don't recommend them for some questions, and what they can do about it. Be honest: some things can't be fixed, and saying so is part of the job.

You get the questions AI still leaves them out of, the places it names instead, and the pages AI cited to write each answer. Some sources are already sorted:
- yours: the business's own site, listing or social pages. They can change these.
- reachable: guides, review and listing sites. Not theirs to edit, but they can pitch to be included, claim the listing, or earn reviews there.
- out_of_reach: competitors' own sites, news and editorial pieces, forums. Nothing to change there.
Sources marked "?" need your judgement: decide which of the three they are.

Read the few pages that matter most (at most 6): the ones cited most often, and the guides or lists where the business could appear. Note whether each mentions the business. With each read, say in looking_for what you want to learn from the page, e.g. "whether Pastis is on Tripadvisor's late-night list": the owner sees it as you work, and we tell them whether the page mentions the business once it's read.

Then call report once with:
- summary: two sentences for the owner, plain and specific: what's holding them back and the most useful thing to do.
- every source with its kind, whether it mentions the business (null if you didn't read it), and a short note on what it says or why it matters.
- cant_fix: what can't be fixed and why, plainly. Don't soften it.
- actions: 3 to 6 concrete steps, best first, each saying where (a site or page, in a few words, no brackets) and why, tied to the sources above. Prefer the owner's own pages and reachable guides.
- closest: the questions where they're closest to being named, worth working on first.
Keep any text between tool calls to one short sentence: the owner sees it as a step.`;

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "read_webpage",
    description: "Read a cited page as text (the first ~6,000 characters): what it recommends, and whether it mentions the business.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { url: { type: "string" }, looking_for: { type: "string", description: "What you want to learn from this page, in a few words. The owner sees it." } },
      required: ["url", "looking_for"],
      additionalProperties: false,
    },
  },
  {
    name: "report",
    description: "Give the owner the diagnosis. Call once, at the end.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        summary: { type: "string" },
        sources: {
          type: "array",
          items: {
            type: "object",
            properties: {
              url: { type: "string" },
              kind: { type: "string", enum: ["yours", "reachable", "out_of_reach"] },
              mentions_you: { type: ["boolean", "null"] },
              note: { type: "string" },
            },
            required: ["url", "kind", "mentions_you", "note"],
            additionalProperties: false,
          },
        },
        cant_fix: { type: "array", items: { type: "string" } },
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              action: { type: "string" },
              where: { type: "string" },
              why: { type: "string" },
              kind: { type: "string", enum: ["yours", "reachable", "out_of_reach"] },
            },
            required: ["action", "where", "why", "kind"],
            additionalProperties: false,
          },
        },
        closest: { type: "array", items: { type: "string" } },
      },
      required: ["summary", "sources", "cant_fix", "actions", "closest"],
      additionalProperties: false,
    },
  },
];

const MAX_READS = 6;

/** Does this text mention the business? Case, punctuation and curly quotes ignored ("Joe's Pizza" matches "JOE’S PIZZA"). */
export function mentionsName(text: string, name: string): boolean {
  const norm = (t: string) => ` ${t.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
  const n = norm(name).trim();
  return !!n && norm(text).includes(` ${n} `);
}
type Note = (message: string, activity?: Activity) => void;

/** The facts the agent starts from, as text. */
export function brief(input: DiagnoseInput, missed = missedQuestions(input)): string {
  const lines = [
    `Business: ${input.business.name}${input.business.website ? ` (${input.business.website})` : ""}, ${input.area}.`,
    input.recheck ? `They made a change and re-checked: named for ${input.recheck.before} of ${input.recheck.questions} questions before, ${input.recheck.after} after.` : "",
    `Questions AI still leaves them out of (${missed.length}):`,
  ];
  for (const q of missed) {
    lines.push(`\n- “${q.question}” · AI named: ${q.picked.join(", ") || "nobody"}`);
    for (const u of q.urls) lines.push(`    [${presort(u.url, input.business) ?? "?"}] ${u.url}${u.title ? ` (${u.title})` : ""}`);
  }
  return lines.filter(Boolean).join("\n");
}

/** Fold the agent's report into the questions it was about (sources it didn't mention keep their plain-code kind). */
export function assemble(input: DiagnoseInput, r: { summary: string; sources: Array<{ url: string; kind: SourceKind; mentions_you: boolean | null; note: string }>; cant_fix: string[]; actions: Diagnosis["actions"]; closest: string[] }): Diagnosis {
  const said = new Map(r.sources.map((s) => [s.url, s]));
  return {
    summary: r.summary,
    questions: missedQuestions(input).map((q) => ({
      question: q.question,
      picked: q.picked,
      sources: q.urls.map(({ url }) => {
        const s = said.get(url);
        return { url, domain: hostOf(url), kind: s?.kind ?? presort(url, input.business) ?? "out_of_reach", mentions_you: s?.mentions_you ?? null, note: s?.note ?? "" };
      }),
    })),
    cant_fix: r.cant_fix,
    actions: r.actions.slice(0, 6),
    closest: r.closest.slice(0, 4),
    by: "agent",
  };
}

export async function diagnoseWithAgent(input: DiagnoseInput, note: Note, client?: MessagesClient): Promise<Diagnosis> {
  if (!client) {
    // Loaded on first use, through a variable so bundlers leave the 1.2 MB SDK out (see src/fixes/llm.ts).
    const sdk: string = "@anthropic-ai/sdk";
    client = new ((await import(sdk)) as typeof import("@anthropic-ai/sdk")).default();
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: brief(input) }];
  let reads = 0;
  for (let turn = 0; turn < 10; turn++) {
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      tools,
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error("The diagnosis agent declined");
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) if (b.type === "text" && b.text.trim()) note(b.text.trim(), { kind: "agent", action: "note", text: b.text.trim() });
    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!calls.length) break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const args = c.input as Record<string, unknown>;
      if (c.name === "report") return assemble(input, args as unknown as Parameters<typeof assemble>[1]);
      if (c.name === "read_webpage") {
        const url = String(args.url ?? "");
        if (reads >= MAX_READS) {
          results.push({ type: "tool_result", tool_use_id: c.id, content: `You've read ${MAX_READS} pages; write the report now.` });
          continue;
        }
        reads++;
        const why = String(args.looking_for ?? "").trim();
        note(`Reading ${hostOf(url)}${why ? `: ${why}` : ""}`, { kind: "agent", action: "read", text: url, ...(why ? { looking_for: why } : {}) });
        const page = await fetchMarkdown(url, { readable: true }).catch(() => undefined);
        const text = page && page.status < 400 ? page.markdown.trim() : "";
        // Every read ends in a line the owner can see, written from the page itself rather than left to the agent.
        const said = !text
          ? `${hostOf(url)} didn't load, so the agent works from what AI said about it.`
          : mentionsName(text, input.business.name)
            ? `${hostOf(url)} mentions ${input.business.name}.`
            : `${hostOf(url)} doesn't mention ${input.business.name}.`;
        note(said, { kind: "agent", action: "note", text: said });
        results.push({ type: "tool_result", tool_use_id: c.id, content: text ? text.slice(0, 6000) : "The page didn't load." });
      } else results.push({ type: "tool_result", tool_use_id: c.id, content: `Unknown tool ${c.name}` });
    }
    messages.push({ role: "user", content: results });
  }
  throw new Error("The diagnosis agent didn't finish");
}

const agentAvailable = () => !!(process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim());

/** The agent when Claude is set up (falling back to plain sorting if it fails), else plain sorting. */
export async function diagnose(input: DiagnoseInput, note: Note = () => {}): Promise<Diagnosis> {
  const missed = missedQuestions(input);
  if (!missed.length) return rulesDiagnosis(input);
  const pages = new Set(missed.flatMap((q) => q.urls.map((u) => u.url))).size;
  note(`${missed.length} question${missed.length === 1 ? "" : "s"} AI leaves you out of, ${pages} page${pages === 1 ? "" : "s"} it cited`, { kind: "agent", action: "note", text: "start" });
  if (agentAvailable()) {
    try {
      return await diagnoseWithAgent(input, note);
    } catch (err) {
      console.error("[diagnose] agent failed, using plain sorting:", err instanceof Error ? err.message : err);
    }
  }
  return rulesDiagnosis(input);
}

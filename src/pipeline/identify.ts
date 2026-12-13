/**
 * The first step of every new check: an agent works out which business the
 * owner means before we ask AI anything. It knows what Surfaced is checking
 * and what it already knows about the business (Beat The Bomb is an escape
 * game with several locations), looks it up on Google Maps through String,
 * reads pages when it needs to, and asks the owner only what it can't settle,
 * such as which location is theirs. Its questions appear inside the live
 * check and the run waits for the answer.
 *
 * Without a Claude key it falls back to a fixed version of the same step: the
 * Maps lookup, asking which match when there are several and what kind of
 * place it is when the category doesn't say.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { fetchMarkdown, searchPlaces, type SearchPlace } from "../engines/string.js";
import type { Activity, QuestionOption } from "./activity.js";
import { kindFromCategory, lookupBusiness } from "./lookup.js";
import { parseGrid, type CustomGrid, type ProfileId } from "./profiles.js";

export interface Identity {
  /** The business's name as it appears on Google Maps (with the location, when that's part of it). */
  business: string;
  /** The page for this business: its location page when it has several. */
  website?: string;
  profile: ProfileId;
  /** The area and the customer questions the agent wrote for this business; unset: the profile's own. */
  grid?: CustomGrid;
}

export interface Question {
  title: string;
  description?: string;
  options: QuestionOption[];
}

export interface IdentifyIO {
  /** Shows a step in the live check. */
  note: (message: string, activity: Activity) => void;
  /** Asks the owner inside the check; resolves with the chosen option's value. */
  ask: (q: Question) => Promise<string>;
}

/** The subset of the SDK client used here, so tests can pass a fake. */
export interface MessagesClient {
  beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } };
}

export const IDENTIFY_MODEL = "claude-opus-5-5";
const MAX_TURNS = 10;
const NEW_YORK = { location: "New York, NY", coordinates: { latitude: 40.73, longitude: -73.99, radius: 15000 } };

const KINDS: Record<Exclude<ProfileId, "quad">, string> = {
  restaurant: "Restaurant or bar",
  experience: "Experience or attraction",
};

const coverage = (["restaurant", "experience"] as const).map((id) => `- ${id}: ${KINDS[id]}`).join("\n");

// TODO(human): tune when the agent should ask the owner rather than decide.
const WHEN_TO_ASK = `Ask the owner only when you can't tell from what you know and what you find:
- the business has several locations and nothing they typed says which one;
- several different businesses match the name;
- the kind of place is genuinely unclear.
Never ask something you can answer yourself, and never ask more than two questions in all.`;

const SYSTEM = `You are the first step of Surfaced, which shows a local business owner how often AI assistants (Google AI Mode, ChatGPT) recommend them when customers ask for a place like theirs, and who gets recommended instead.

The owner has typed their business. Before we ask AI anything, work out exactly which business it is:
1. Its name as it appears on Google Maps, including the location when it has several.
2. Its own web page: the page for this location when the business has several.
3. What kind of place it is, which decides the questions we ask AI:
${coverage}

Use what you already know about the business. Look it up on Google Maps to confirm it and find the location; read a web page when you need the location's own page.

${WHEN_TO_ASK}

Questions are shown inside the live check as a short card with one-tap options: give each option a short label (a location's name, a kind of place) and a one-line description (an address, a category, a rating). The owner can always pick "None of these".

Before start_check, find out what this place is known for: read its website (the homepage, and its menu or about page if one is linked). Note its kind or cuisine, its signature dishes or experiences, price, vibe, when it's busiest (brunch, late night…), and the landmarks around it.

When you're sure, call start_check. With it, set up what we ask AI for this business:
- The area: the neighbourhood the business is in, as customers would name it (e.g. "Greenwich Village"), and its centre's latitude and longitude. We ask AI from there.
- 10 questions real customers would put to Google or ChatGPT when looking for a place like this one in that area, without naming the business. Each one about a different reason someone would choose this place: its kind or cuisine, a signature dish or experience, an occasion, a time of day, a group size, price, a nearby landmark, the vibe, a dietary need when it fits. At most one about dates or romance. Lean on what this place is actually good at, so whether AI names it tells the owner something. Five short searches, as people type them, and five longer, conversational ones, as people ask ChatGPT. Give each a short "intent" that finishes the sentence "AI never suggests you for…", e.g. "a quick slice".
- 2 or 3 Google Maps searches that find the places competing for the same customers nearby (e.g. "pizza"). Keep any text you write between tool calls to one short sentence: the owner sees it as a step in the check.`;

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_google_maps",
    description:
      "Search Google Maps (the Places tab) for businesses. Returns up to 8 places with name, category, address, rating, reviews and website. Use it to confirm the business and find its locations.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to search, e.g. the business name, or the name plus a neighbourhood." },
        near: { type: "string", description: 'Where to search, e.g. "New York, NY" or "Brooklyn, NY". Empty for all of New York.' },
      },
      required: ["query", "near"],
      additionalProperties: false,
    },
  },
  {
    name: "read_webpage",
    description: "Read a web page as text (the first ~6,000 characters). Use it to find a business's locations or the page for one location.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_owner",
    description:
      "Ask the business owner one multiple-choice question, shown inside the live check. Returns the label they picked, or \"None of these\". Only for what you can't settle yourself.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        question: { type: "string", description: 'Short and direct, e.g. "Which Beat The Bomb is yours?"' },
        why: { type: "string", description: "One short line under the question: why you're asking." },
        options: {
          type: "array",
          items: {
            type: "object",
            properties: { label: { type: "string" }, detail: { type: "string" } },
            required: ["label", "detail"],
            additionalProperties: false,
          },
        },
      },
      required: ["question", "why", "options"],
      additionalProperties: false,
    },
  },
  {
    name: "start_check",
    description: "Start the check for the business you identified. Call it once, when you're sure.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "The business's name as on Google Maps." },
        website: { type: "string", description: "Its web page (the location's page when it has several), or empty if it has none." },
        kind: { type: "string", enum: ["restaurant", "experience"] },
        summary: { type: "string", description: 'One short sentence for the owner, e.g. "Beat The Bomb Brooklyn, the escape game at 255 Water St."' },
        area_name: { type: "string", description: 'The neighbourhood, as customers name it, e.g. "Greenwich Village".' },
        area_latitude: { type: "number" },
        area_longitude: { type: "number" },
        questions: {
          type: "array",
          description: "10 customer questions for this business's area, five short and five conversational.",
          items: {
            type: "object",
            properties: { text: { type: "string" }, intent: { type: "string" } },
            required: ["text", "intent"],
            additionalProperties: false,
          },
        },
        rival_searches: { type: "array", items: { type: "string" }, description: 'Google Maps searches for nearby rivals, e.g. "pizza".' },
      },
      required: ["name", "website", "kind", "summary", "area_name", "area_latitude", "area_longitude", "questions", "rival_searches"],
      additionalProperties: false,
    },
  },
];

const NONE = "None of these";

const placeLine = (p: SearchPlace) =>
  [p.name, p.category, p.address, p.rating ? `${p.rating}★${p.reviews ? ` (${p.reviews})` : ""}` : "", p.url].filter(Boolean).join(" | ");

async function runTool(name: string, input: Record<string, unknown>, io: IdentifyIO): Promise<{ text: string; done?: Identity }> {
  switch (name) {
    case "search_google_maps": {
      const query = String(input.query ?? "");
      const near = String(input.near ?? "").trim();
      io.note(`Looking up “${query}” on Google Maps${near ? ` near ${near}` : ""}`, { kind: "agent", action: "search", text: query });
      // String's place search needs coordinates as well as a place name: without them it finds nothing.
      const places = await searchPlaces(query, near ? { location: near, coordinates: NEW_YORK.coordinates } : NEW_YORK).catch(() => [] as SearchPlace[]);
      return { text: places.length ? places.slice(0, 8).map((p, i) => `${i + 1}. ${placeLine(p)}`).join("\n") : "No places found." };
    }
    case "read_webpage": {
      const url = String(input.url ?? "");
      io.note(`Reading ${url}`, { kind: "agent", action: "read", text: url });
      const page = await fetchMarkdown(url, { readable: true }).catch(() => undefined);
      if (!page || page.status >= 400 || !page.markdown.trim()) return { text: "The page didn't load." };
      return { text: page.markdown.slice(0, 6000) };
    }
    case "ask_owner": {
      const options = (input.options as Array<{ label: string; detail: string }> | undefined) ?? [];
      const choice = await io.ask({
        title: String(input.question ?? ""),
        description: String(input.why ?? "") || undefined,
        options: [...options.map((o) => ({ value: o.label, label: o.label, description: o.detail || undefined })), { value: NONE, label: NONE }],
      });
      return { text: `The owner picked: ${choice}` };
    }
    case "start_check": {
      const kind = input.kind === "experience" ? "experience" : "restaurant";
      const website = String(input.website ?? "").trim() || undefined;
      io.note(String(input.summary ?? input.name), { kind: "agent", action: "note", text: String(input.summary ?? "") });
      return { text: "Started.", done: { business: String(input.name), website, profile: kind, grid: gridFrom(input) } };
    }
  }
  return { text: `Unknown tool ${name}` };
}

/** The agent's area and questions as a grid, or undefined when they don't hold up (the profile's own are used). */
export function gridFrom(input: Record<string, unknown>): CustomGrid | undefined {
  const name = String(input.area_name ?? "").trim();
  if (!name) return undefined;
  const questions = (input.questions as Array<{ text?: unknown; intent?: unknown }> | undefined) ?? [];
  return parseGrid({
    area: {
      short: `in ${name}`,
      api_location: `${name}, New York, NY`,
      api_coordinates: { latitude: Number(input.area_latitude), longitude: Number(input.area_longitude), radius_m: 1500 },
    },
    prompts: questions.map((q, i) => {
      const text = String(q.text ?? "").trim();
      return {
        id: `q${String(i + 1).padStart(2, "0")}`,
        text,
        intent: String(q.intent ?? "").trim().toLowerCase() || "other",
        qualifier: "none",
        phrasing: text.split(/\s+/).length > 9 ? "conversational" : "short",
        split: "holdout",
        fast_mode: true,
      };
    }),
    competitorQueries: ((input.rival_searches as unknown[] | undefined) ?? []).map(String).filter(Boolean),
  });
}

/** Identify the business with the agent. Throws when Claude can't be reached, so the caller can fall back. */
export async function identifyWithAgent(typed: { business: string; website?: string }, io: IdentifyIO, client?: MessagesClient): Promise<Identity> {
  if (!client) {
    // Loaded on first use, through a variable so bundlers leave the 1.2 MB SDK out (see src/fixes/llm.ts).
    const sdk: string = "@anthropic-ai/sdk";
    client = new ((await import(sdk)) as typeof import("@anthropic-ai/sdk")).default();
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: "user", content: `The owner typed: “${typed.business}”${typed.website ? `\nTheir website: ${typed.website}` : ""}` },
  ];
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await client.beta.messages.create({
      model: IDENTIFY_MODEL,
      max_tokens: 16000,
      // A short, well-specified lookup: keep it quick.
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      tools,
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error("The lookup agent declined");
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) if (b.type === "text" && b.text.trim()) io.note(b.text.trim(), { kind: "agent", action: "note", text: b.text.trim() });
    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!calls.length) break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const r = await runTool(c.name, c.input as Record<string, unknown>, io);
      if (r.done) return r.done;
      results.push({ type: "tool_result", tool_use_id: c.id, content: r.text });
    }
    messages.push({ role: "user", content: results });
  }
  throw new Error("The lookup agent didn't settle on a business");
}

/** The same step without Claude: a Maps lookup, asking only what it can't settle. */
export async function identifyWithoutAgent(typed: { business: string; website?: string }, io: IdentifyIO): Promise<Identity> {
  io.note(`Looking up “${typed.business}” on Google Maps`, { kind: "agent", action: "search", text: typed.business });
  const { candidates } = await lookupBusiness(typed.business);
  let pick: (typeof candidates)[number] | undefined = candidates[0];
  if (candidates.length > 1) {
    const v = await io.ask({
      title: `Which ${typed.business} is yours?`,
      description: `We found ${candidates.length} places on Google Maps in New York.`,
      options: [
        ...candidates.map((c, i) => ({ value: String(i), label: c.name, description: [c.category, c.address?.replace(/, United States$/, "")].filter(Boolean).join(" · ") })),
        { value: NONE, label: NONE },
      ],
    });
    pick = v === NONE ? undefined : candidates[Number(v)];
  }
  if (pick?.kind === "quad") return { business: pick.name, website: typed.website || pick.website, profile: "quad" };
  let profile: ProfileId | null = pick?.kind ?? kindFromCategory(pick?.category);
  if (!profile) {
    const v = await io.ask({
      title: `What kind of place is ${pick?.name ?? typed.business}?`,
      description: "So we ask AI the questions your customers ask.",
      options: (["restaurant", "experience"] as const).map((id) => ({ value: id, label: KINDS[id] })),
    });
    profile = v === "experience" ? "experience" : "restaurant";
  }
  return { business: pick?.name ?? typed.business, website: typed.website || pick?.website, profile };
}

/** Claude is configured (on Netlify, the AI Gateway sets the key). */
export const agentAvailable = () => !!(process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim());

export async function identifyBusiness(typed: { business: string; website?: string }, io: IdentifyIO): Promise<Identity> {
  if (agentAvailable()) {
    try {
      return await identifyWithAgent(typed, io);
    } catch (err) {
      console.error("[identify] agent failed, falling back:", err instanceof Error ? err.message : err);
    }
  }
  return identifyWithoutAgent(typed, io);
}

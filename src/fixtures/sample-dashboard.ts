/**
 * Sample dashboard for building the UI and as the stage fallback when no keys
 * are set. Every business, site and answer here is made up (".example"
 * domains), and the dashboard labels it "Sample data". The answers go through
 * the real parser and scoring, so the numbers are internally consistent.
 *
 * The accuracy, facts, fixes and simulation sections are placeholders in the
 * shapes 2a and 2b will fill; they are not simulator output.
 */
import type { AuditAnswer } from "../pipeline/audit.js";
import { parseAnswers } from "../pipeline/audit.js";
import { buildDashboard } from "../pipeline/build.js";
import type { DashboardData } from "../pipeline/dashboard.js";
import { makeBusiness, Roster } from "../pipeline/roster.js";
import type { EngineId, Prompt } from "../shared/types.js";

export const SAMPLE_TARGET = makeBusiness("Harbor Test Kitchen", { website: "https://harbortestkitchen.example", aliases: ["Harbor Kitchen"] });

const RIVALS = {
  lantern: "Lantern Room",
  pier: "Pier Nine Oyster Bar",
  cobble: "Cobble & Vine",
  ash: "Saint Ash",
  ledger: "Little Ledger",
  tin: "Tin Cup Tacos",
  north: "Northline Diner",
  velvet: "Velvet Hour",
} as const;
type Rival = keyof typeof RIVALS;

/** Who each intent's answers recommend, in order. "you" marks where the target appears. */
const LINEUPS: Record<string, Array<Array<Rival | "you">>> = {
  date_night: [
    ["lantern", "ash", "you", "cobble"],
    ["lantern", "cobble", "ash"],
  ],
  cheap_eats: [
    ["tin", "north", "ledger"],
    ["tin", "ledger"],
  ],
  group_dinner: [
    ["pier", "lantern", "cobble"],
    ["lantern", "pier", "you"],
  ],
  quick_lunch: [
    ["ledger", "tin"],
    ["ledger", "north"],
  ],
  drinks: [
    ["velvet", "lantern", "ash"],
    ["lantern", "velvet"],
  ],
};

const BLURB: Record<Rival | "you", string> = {
  lantern: "candlelit room, a long natural wine list and a tasting menu that's open until 1am on weekends",
  pier: "big communal tables, oysters by the dozen and an easy online booking page for groups up to 12",
  cobble: "small plates and a quiet back garden; plenty of vegetarian dishes",
  ash: "moody cocktail bar with a short, serious food menu; takes reservations on Resy",
  ledger: "counter-service sandwiches, most under $15, in and out in ten minutes",
  tin: "tacos from $4 and a walk-up window; open late",
  north: "classic diner, fast service and a full vegetarian section",
  velvet: "rooftop bar with views of the Hudson; best on weekdays before 9pm",
  you: "seafood spot with a raw bar and a warm dining room; good for sharing",
};

const SOURCES = [
  { url: "https://nyc-eats-guide.example/meatpacking-best", title: "The 12 best restaurants in the Meatpacking District", host: "nyc-eats-guide.example" },
  { url: "https://weekly-plate.example/where-to-eat-west-village-meatpacking", title: "Where to eat near the High Line right now", host: "weekly-plate.example" },
  { url: "https://citytable.example/lists/late-night-nyc", title: "Late-night eats worth staying up for", host: "citytable.example" },
];

function answerText(lineup: Array<Rival | "you">, conversational: boolean): string {
  const lead = conversational ? "Here are a few places I'd suggest:" : "Top picks nearby:";
  const lines = lineup.map((k) => `- **${k === "you" ? SAMPLE_TARGET.name : RIVALS[k]}** – ${BLURB[k]}.`);
  return `${lead}\n\n${lines.join("\n")}\n\nBook ahead on Friday and Saturday nights.`;
}

function sampleAnswers(prompts: Prompt[], engines: EngineId[]): AuditAnswer[] {
  const out: AuditAnswer[] = [];
  prompts.forEach((p, i) => {
    engines.forEach((engine, e) => {
      const variants = LINEUPS[p.intent] ?? [["lantern", "pier", "cobble"]];
      // ChatGPT gets the first variant, AI Mode the second, so engines differ a little.
      const lineup = variants[(e + i) % variants.length]!;
      const s1 = SOURCES[(i + e) % SOURCES.length]!;
      const s2 = SOURCES[(i + e + 1) % SOURCES.length]!;
      const first = lineup[0]!;
      const firstName = first === "you" ? SAMPLE_TARGET.name : RIVALS[first];
      out.push({
        ok: true,
        prompt_id: p.id,
        engine,
        query: p.text,
        run: 0,
        text: answerText(lineup, p.phrasing === "conversational"),
        citations: [
          { url: s1.url, title: s1.title, snippet: `${firstName}: ${BLURB[first]}.` },
          { url: s2.url, title: s2.title, snippet: `A neighbourhood favourite, ${firstName} has ${BLURB[first]}.` },
          ...(lineup.includes("you") ? [{ url: "https://harbortestkitchen.example/", title: "Harbor Test Kitchen", snippet: "Seafood and raw bar in the Meatpacking District." }] : []),
        ],
        places: [],
        fetched_at: "2026-12-12T15:00:00.000Z",
      });
    });
  });
  return out;
}

export function sampleDashboard(prompts: Prompt[]): DashboardData {
  const fast = prompts.filter((p) => p.fast_mode);
  const engines: EngineId[] = ["google_ai_mode", "chatgpt"];
  const roster = new Roster(SAMPLE_TARGET, Object.values(RIVALS).map((n) => makeBusiness(n)));
  const answers = sampleAnswers(fast, engines);
  const records = parseAnswers(answers, roster);
  const data = buildDashboard({
    roster,
    prompts: fast,
    records,
    answers,
    engines,
    runs: 1,
    mode: "fast",
    area: "the Meatpacking District",
    source: "sample",
    place: { category: "Seafood restaurant", address: "100 Example Street, New York, NY", rating: 4.5, reviews: 312 },
  });

  data.facts = [
    { key: "address", label: "Address", value: "100 Example Street", sources: [], disagree: false },
    { key: "phone", label: "Phone", value: "(212) 555-0142", sources: [], disagree: false },
    {
      key: "hours_fri",
      label: "Friday hours",
      value: "5pm – midnight",
      sources: [
        { source: "Your website", value: "5pm – midnight", url: "https://harbortestkitchen.example" },
        { source: "Google", value: "5pm – midnight" },
        { source: "Yelp", value: "5pm – 11pm", url: "https://yelp.example/biz/harbor-test-kitchen" },
      ],
      disagree: true,
    },
    { key: "hours_mon", label: "Monday", value: "Closed", sources: [], disagree: false },
    { key: "price", label: "Typical main", value: "$28 – $42", sources: [], disagree: false },
    { key: "reservations", label: "Reservations", value: "Yes, on Resy or by phone", sources: [], disagree: false },
    { key: "vegetarian", label: "Vegetarian options", value: "Yes", sources: [], disagree: false },
    { key: "wheelchair", label: "Wheelchair access", value: "Yes", sources: [], disagree: false },
  ];

  data.accuracy = {
    headline_text: "6 of 8 facts correct",
    correct: 6,
    measured: 8,
    items: [
      {
        question_id: "friday_close",
        label: "outdated",
        label_text: "Out of date",
        said: "11pm",
        truth: "midnight",
        evidence: { url: "https://yelp.example/biz/harbor-test-kitchen", paragraph: "Fri 5:00 PM - 11:00 PM" },
      },
      { question_id: "vegetarian", label: "missing_or_hedged", label_text: "Not sure", said: null, truth: "Yes" },
      { question_id: "address", label: "correct", label_text: "Correct", said: "100 Example Street", truth: "100 Example Street" },
      { question_id: "phone", label: "correct", label_text: "Correct", said: "(212) 555-0142", truth: "(212) 555-0142" },
      { question_id: "monday", label: "correct", label_text: "Correct", said: "Closed", truth: "Closed" },
      { question_id: "price", label: "correct", label_text: "Correct", said: "$25 – $40", truth: "$28 – $42" },
      { question_id: "reservations", label: "correct", label_text: "Correct", said: "Yes, Resy", truth: "Yes" },
      { question_id: "wheelchair", label: "correct", label_text: "Correct", said: "Yes", truth: "Yes" },
    ],
  };

  data.fixes = [
    {
      id: "late_hours",
      title: "Say you're open late, everywhere",
      why: "Answers about late dinners never name you. Your Yelp page still says you close at 11pm on Fridays.",
      where: "Yelp, Google Business Profile, website",
      text: "Open until midnight Friday and Saturday, with the full menu and raw bar until close.",
      lift_points: 15,
      range: [5, 25],
      real: true,
    },
    {
      id: "groups",
      title: "Tell AI you take big groups",
      why: "Group-dinner answers pick places that mention tables for 8 or more. Your pages don't say.",
      where: "Website, Google Business Profile",
      text: "Our long table seats up to 12. Book groups of 8 or more on Resy or by calling (212) 555-0142.",
      lift_points: 10,
      range: [0, 20],
      real: false,
    },
    {
      id: "vegetarian",
      title: "List your vegetarian dishes in text",
      why: "AI hedges when asked about vegetarian options; your menu is a PDF it can't read.",
      where: "Website",
      text: "Vegetarian: charred leeks with romesco ($18), mushroom risotto ($26), market greens ($14).",
      lift_points: 5,
      range: [-5, 15],
      real: false,
    },
    {
      id: "guide",
      title: "Ask the guide AI reads most to consider you",
      why: "nyc-eats-guide.example is cited in most answers that leave you out.",
      where: "Outreach (draft for you to send)",
      text: "Hi, we're a seafood restaurant on Example Street…",
      what_if: true,
    },
  ];

  // Before = today's sample answers on held-out prompts; after is a placeholder until 2a/2b run.
  const held = new Set(fast.filter((p) => p.split === "holdout").map((p) => p.id));
  const heldRecs = records.filter((r) => held.has(r.prompt) && r.status === "ok");
  const before = heldRecs.filter((r) => r.businesses_mentioned_in_order.includes(SAMPLE_TARGET.id)).length;
  const after = Math.min(heldRecs.length, before + Math.round(0.15 * heldRecs.length));
  data.simulation = {
    before: { count: before, of: heldRecs.length, rate: heldRecs.length ? before / heldRecs.length : null },
    after: { count: after, of: heldRecs.length, rate: heldRecs.length ? after / heldRecs.length : null },
    fix_id: "late_hours",
    lift_points: heldRecs.length ? Math.round(((after - before) / heldRecs.length) * 100) : 0,
    range: [5, 25],
    held_out_prompts: held.size,
    real: true,
  };
  // Keep the fix card's number identical to the before-and-after panel.
  const top = data.fixes.find((f) => f.id === data.simulation!.fix_id);
  if (top) top.lift_points = data.simulation.lift_points;
  return data;
}

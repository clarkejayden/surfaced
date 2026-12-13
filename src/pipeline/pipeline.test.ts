import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleDashboard, SAMPLE_TARGET } from "../fixtures/sample-dashboard.js";
import { loadPrompts } from "../shared/prompts.js";
import { pickPlace, nameSimilarity } from "./onboard.js";
import { autoAliases, extractCandidateNames, makeBusiness, Roster, slugId } from "./roster.js";
import { sentenceNaming, splitParagraphs, traceClaim } from "./trace.js";

test("autoAliases strips suffixes but never leaves a common word", () => {
  assert.deepEqual(autoAliases("Da Capo Ristorante"), ["Da Capo"]);
  assert.deepEqual(autoAliases("Pastis NYC"), ["Pastis"]);
  assert.deepEqual(autoAliases("The Standard Grill"), ["Standard Grill"]);
  assert.deepEqual(autoAliases("The Standard"), []);
  assert.ok(autoAliases("Bar & Restaurant Foo - Since 1999").includes("Bar & Restaurant Foo"));
});

test("makeBusiness ignores listing sites as domains", () => {
  assert.deepEqual(makeBusiness("X", { website: "https://www.yelp.com/biz/x" }).domains, []);
  assert.deepEqual(makeBusiness("X", { website: "https://www.xnyc.com/menu" }).domains, ["xnyc.com"]);
  assert.equal(slugId("Cobble & Vine"), "cobble_and_vine");
});

test("Roster merges duplicates by name and finds mentions in order", () => {
  const r = new Roster(makeBusiness("Da Capo Ristorante"), [makeBusiness("Pastis")]);
  assert.equal(r.add(makeBusiness("Da Capo")), "da_capo_ristorante");
  assert.equal(r.all().length, 2);
  assert.deepEqual(r.mentions("Try **Pastis** or Da Capo."), ["pastis", "da_capo_ristorante"]);
});

test("extractCandidateNames picks list-item and heading names, not labels", () => {
  const md = [
    "Here are some options:",
    "- **Pastis** – French bistro",
    "1. **Sirrah**: tasting menu",
    "### Lady Delilah",
    "- **Why go:** great views",
    "- **Vibe** – lively",
    "## Where should you go?",
  ].join("\n");
  assert.deepEqual(extractCandidateNames(md), ["Pastis", "Sirrah", "Lady Delilah"]);
});

test("pickPlace needs a close name match", () => {
  const places = [
    { position: 1, name: "Pastis" },
    { position: 2, name: "Da Capo Ristorante" },
  ];
  assert.equal(pickPlace("da capo", places)?.name, "Da Capo Ristorante");
  assert.equal(pickPlace("Totally Different", places), undefined);
  assert.ok(nameSimilarity("Cobble & Vine", "Cobble and Vine") === 1);
});

test("traceClaim finds the paragraph a claim came from", () => {
  const pages = [
    { url: "https://a.example", markdown: "# Guide\n\nPastis is open until 1am on Fridays.\n\nDa Capo closes at 11pm on Friday nights, earlier on Sundays." },
    { url: "https://b.example", markdown: "Da Capo has pasta.\n\nSome other paragraph about weather in the city." },
  ];
  const t = traceClaim("Da Capo closes at 11pm on Friday", pages, ["Da Capo"]);
  assert.equal(t?.url, "https://a.example");
  assert.match(t!.paragraph, /11pm/);
  assert.equal(splitParagraphs("- one item here is long\n- two item here is long").length, 2);
  assert.equal(sentenceNaming("Intro. - **Pastis** is great.\nOther.", ["Pastis"]), "**Pastis** is great.");
});

test("sample dashboard runs through the real parser and scoring", async () => {
  const d = sampleDashboard(await loadPrompts());
  assert.equal(d.source, "sample");
  assert.equal(d.business.id, SAMPLE_TARGET.id);
  assert.equal(d.visibility.mention.of, 20);
  assert.ok(d.visibility.mention.count > 0 && d.visibility.mention.count < 20);
  assert.match(d.visibility.headline_text, /^Named in \d+ of 20 answers/);
  assert.ok(d.ladder[0] && !d.ladder[0].is_target, "a rival leads the ladder");
  assert.ok(d.insights.some((i) => i.kind === "never_named"));
  assert.ok(d.insights.some((i) => i.kind === "top_rival"));
  assert.equal(d.by_intent.length, 5);
});

test("AI Mode: place cards count as mentions, headings like 'Quick Comparison' aren't names", async () => {
  const { mentionsWithPlaces } = await import("./audit.js");
  const { stripHighlights } = await import("../engines/string.js");
  const r = new Roster(makeBusiness("Pastis"), [makeBusiness("The Tippler"), makeBusiness("Bathtub Gin")]);
  const a = {
    ok: true as const, prompt_id: "p", engine: "google_ai_mode" as const, query: "q", run: 0, fetched_at: "",
    text: "Tucked beneath Chelsea Market. Try **Bathtub Gin** too.", citations: [],
    places: [{ name: "The Tippler" }, { name: "Bathtub Gin" }],
  };
  assert.deepEqual(mentionsWithPlaces(a, r), ["bathtub_gin", "the_tippler"]);
  assert.deepEqual(extractCandidateNames("## Quick Comparison\n## Top Late-Night Spots\n- **Sirrah** – wine bar"), ["Sirrah"]);
  assert.equal(stripHighlights("from [Highlight start] buzzy bistros [Highlight end] to"), "from buzzy bistros to");
});

test("section headings over a list aren't names; plain 'Name (address):' items are", () => {
  const md = "#### Casual & Pubs\n\n- Brass Monkey (55 Little W 12th St): pub\n- Common Ground Bar (63 Gansevoort St) – bar";
  assert.deepEqual(extractCandidateNames(md), ["Brass Monkey", "Common Ground Bar"]);
});

test("generic topic labels, dates and advice lines aren't names", () => {
  const md = [
    "### Arts",
    "Some text",
    "### Finance",
    "Text",
    "#### Academic & Career",
    "x",
    "### Business School",
    "x",
    "### Monday, December 14",
    "x",
    "- **App** – an app",
    "- **Start with LionHub.** It lists every group.",
    "- **LionHub** – Columbia's group directory",
    "- **Columbia Business School** – MBA clubs",
    "- **Wat2Do** – events",
    "- **University Life** – calendar",
    "- **Arts Initiative** – calendar",
  ].join("\n");
  assert.deepEqual(extractCandidateNames(md), ["LionHub", "Columbia Business School", "Wat2Do", "University Life", "Arts Initiative"]);
});

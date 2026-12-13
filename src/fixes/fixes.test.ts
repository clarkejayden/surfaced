import { test } from "node:test";
import assert from "node:assert/strict";
import { factCheckRewrite } from "./factcheck.js";
import { estimateLift, formatLift, judgeLift, runFixTournament, type LiftEstimate } from "./lift.js";
import { STRATEGIES, buildFixPackage, generateRewrite, leadSentence, pickStrategies } from "./strategies.js";
import { restaurantJsonLd } from "./jsonld.js";
import { claudeRewriter, gptRewriter, rewriterFromEnv } from "./llm.js";
import { addMissingHours, footerControl, removeCompetitorFaq, removeSection, runExperiment, whatIfListed } from "./diagnosis.js";
import { withEditedSnapshot } from "../simulator/simulate.js";
import { demoBusiness as target, demoFactSheet as sheet, demoOnlineService as online, demoRival as rival } from "../fixtures/demo.js";
import type { AnswerRecord, Prompt, SimulateFn, Snapshot, SnapshotSet } from "../shared/types.js";

// ---------- fixtures ----------

const prompts: Prompt[] = Array.from({ length: 10 }, (_, i) => ({
  id: `p${i}`,
  text: `prompt ${i}`,
  intent: "dinner",
  qualifier: "late",
  phrasing: "short",
  split: i < 6 ? "tuning" : "holdout",
  fast_mode: true,
}));

const snap = (id: string, kind: Snapshot["kind"], markdown: string, business_id?: string): Snapshot => ({
  id,
  url: `https://${id}.example`,
  kind,
  business_id,
  fetched_at: "2026-12-12T00:00:00Z",
  markdown,
});

const own = snap("own", "own_site", "# Harbor Test Kitchen\n\nSeafood by the river.", target.id);
const rivalPage = snap("rival", "own_site", "# Rival Tavern\n\nBurgers.\n\n## FAQ\n\nOpen late.\n\n## Contact\n\nCall us.", rival.id);
const list = snap("list", "listicle", "# Best late-night spots\n\n## Rival Tavern\n\nGreat burgers.");

const baseline: SnapshotSet = {
  id: "base",
  context: Object.fromEntries(prompts.map((p) => [p.id, ["own", "rival", "list"]])),
  snapshots: { own, rival: rivalPage, list },
};

/**
 * Fake 2a simulator: deterministic per (prompt, order, seed). The target is named
 * when a page about it has an FAQ or a best-of list names it, plus on 1 in 5
 * (prompt, order) pairs by chance. Rival Tavern is named when its FAQ is present.
 */
const fakeSimulate: SimulateFn = async (ps, set, { engine, orders, seed }) => {
  const out: AnswerRecord[] = [];
  for (const p of ps) {
    const pages = (set.context[p.id] ?? []).map((id) => set.snapshots[id]!);
    const helped = pages.some(
      (s) => (s.business_id === target.id && /Frequently asked questions/.test(s.markdown)) || (s.kind === "listicle" && s.markdown.includes(target.name)),
    );
    const rivalFaq = pages.some((s) => s.business_id === rival.id && /## FAQ/.test(s.markdown));
    for (let run = 0; run < orders; run++) {
      const lucky = (Number(p.id.slice(1)) * 7 + run * 3 + seed) % 5 === 0;
      const named: string[] = [];
      if (rivalFaq) named.push(rival.id);
      if (helped || lucky || !rivalFaq) named.push(target.id);
      out.push({
        prompt: p.id, engine, run, businesses_mentioned_in_order: named, cited_urls: [], raw_text: "",
        status: "ok", source: "simulated", created_at: "2026-12-12T00:00:00Z", snapshot_set_id: set.id,
      });
    }
  }
  return out;
};

const options = { engines: ["google_ai_mode" as const], orders: 3, seed: 42, resamples: 500 };

// ---------- fact-check ----------

test("factCheckRewrite keeps supported claims and removes invented ones", () => {
  const rewrite = [
    "# Harbor Test Kitchen",
    "Open until midnight on Fridays. Mains are $28 to $42.",
    "- Voted best seafood in NYC by locals. Call (212) 555-0142 to book.",
    "“The finest oysters I have ever eaten,” says one guest. 95% of diners return.",
    "We have served the neighbourhood since 1998.",
    "Open until 2am on Saturdays.",
  ].join("\n");
  const { text, removed } = factCheckRewrite(rewrite, sheet, own.markdown);
  assert.match(text, /Open until midnight on Fridays\. Mains are \$28 to \$42\./);
  assert.match(text, /- Call \(212\) 555-0142 to book\./);
  assert.doesNotMatch(text, /Voted|finest|95%|1998|2am/);
  assert.equal(removed.length, 5);
});

test("claims already on the original page may stay", () => {
  const original = "# X\n\nAward-winning since 1998.";
  const { removed } = factCheckRewrite("Award-winning since 1998.", sheet, original);
  assert.deepEqual(removed, []);
});

// ---------- strategies ----------

test("template strategies pass their own fact-check and produce paste-ready packages", async () => {
  for (const id of ["answer_first_faq", "structured_data"] as const) {
    const r = await generateRewrite(STRATEGIES[id], { snapshot: own, sheet });
    assert.deepEqual(r.removed, [], `${id} removed: ${JSON.stringify(r.removed)}`);
    const pkg = buildFixPackage(r, sheet);
    assert.equal(pkg.target, "own_site");
    assert.match(pkg.json_ld_tag!, /application\/ld\+json/);
    assert.doesNotMatch(pkg.paste_text, /```/);
  }
});

test("fixes refuse pages the owner does not control, and LLM strategies need a rewriter", async () => {
  await assert.rejects(generateRewrite(STRATEGIES.content_improvement, { snapshot: list, sheet }, async () => ""), /own_site/);
  await assert.rejects(generateRewrite(STRATEGIES.content_improvement, { snapshot: own, sheet }), /needs an LLM/);
  assert.deepEqual(pickStrategies({ fast: true, hasLlm: false }).map((s) => s.id), ["answer_first_faq", "structured_data"]);
  assert.equal(pickStrategies({ fast: false, hasLlm: true }).length, 4);
});

test("LLM output is fact-checked; Google Business Profile text is clipped to 750 characters", async () => {
  const gbp = snap("gbp", "google_business_profile", "Seafood.", target.id);
  const llm = async () => `${"Fresh seafood in the Meatpacking District. ".repeat(30)}Rated 4.9 stars by guests.`;
  const r = await generateRewrite(STRATEGIES.content_improvement, { snapshot: gbp, sheet }, llm);
  assert.ok(r.markdown.length <= 750);
  assert.ok(r.removed.some((x) => /4\.9/.test(x.sentence)));
});

test("JSON-LD holds only fact-sheet values", () => {
  const ld = restaurantJsonLd(sheet) as Record<string, any>;
  assert.equal(ld.telephone, "+1-212-555-0142");
  assert.equal(ld.openingHoursSpecification.length, 6); // closed Mondays
  assert.equal(ld.priceRange, "$28-$42");
});

// ---------- lift ----------

test("estimateLift: identical runs give zero lift with a zero-width range", async () => {
  const recs = await fakeSimulate(prompts, baseline, { engine: "google_ai_mode", orders: 3, seed: 1 });
  const l = estimateLift(recs, recs, prompts.map((p) => p.id), target, 200, 1);
  assert.equal(l.lift_points, 0);
  assert.deepEqual(l.range95, [0, 0]);
});

test("judgeLift applies the 10-point bar and the negative-control gate", () => {
  const est = (lift: number, range: [number, number]): LiftEstimate => ({
    prompt_ids: [], before: { count: 0, of: 1, rate: 0 }, after: { count: 0, of: 1, rate: 0 }, lift_points: lift, range95: range,
    coverage: { before: { total: 1, scored: 1, error: 0, no_answer: 0 }, after: { total: 1, scored: 1, error: 0, no_answer: 0 } },
  });
  assert.equal(judgeLift(est(25, [10, 40]), est(1, [-3, 4])).real, true);
  assert.equal(judgeLift(est(8, [2, 14]), est(1, [-3, 4])).real, false);
  assert.equal(judgeLift(est(25, [10, 40]), est(12, [5, 20])).real, false);
  assert.equal(judgeLift(est(25, [10, 40]), est(4, [1, 7])).real, false);
});

test("runFixTournament picks on tuning, reports held-out, and never runs losers on held-out", async () => {
  const calls: Array<{ set: string; prompts: string[] }> = [];
  const spy: SimulateFn = async (ps, set, o) => {
    calls.push({ set: set.id, prompts: ps.map((p) => p.id) });
    return fakeSimulate(ps, set, o);
  };
  const candidates = await Promise.all(
    (["answer_first_faq", "structured_data"] as const).map(async (id) => {
      const r = await generateRewrite(STRATEGIES[id], { snapshot: own, sheet });
      return { id, label: STRATEGIES[id].label, set: withEditedSnapshot(baseline, own, r.markdown, `base+${id}`) };
    }),
  );
  const result = await runFixTournament({
    simulate: spy, prompts, target, baseline, candidates,
    negativeControl: footerControl(baseline, "own").set,
    positiveControl: whatIfListed(baseline, "list", sheet),
    options,
  });
  assert.equal(result.winner?.id, "answer_first_faq");
  assert.deepEqual(result.heldout!.prompt_ids, ["p6", "p7", "p8", "p9"]);
  assert.ok(result.heldout!.lift_points! >= 10);
  assert.equal(result.negative_control!.lift_points, 0);
  assert.equal(result.verdict!.real, true);
  assert.ok(result.positive_control!.lift_points! >= 10);
  assert.equal(result.positive_control!.prompt_ids.length, 10); // every prompt reads the list, both splits
  assert.deepEqual(result.verdict!.warnings, []);
  const heldoutIds = new Set(["p6", "p7", "p8", "p9"]);
  const loserHeldout = calls.filter((c) => c.set === "base+structured_data" && c.prompts.some((p) => heldoutIds.has(p)));
  assert.equal(loserHeldout.length, 0);
});

// ---------- diagnosis ----------

test("removeSection removes one section and keeps the rest", () => {
  const { markdown } = removeSection(rivalPage.markdown, /faq/i);
  assert.doesNotMatch(markdown, /Open late/);
  assert.match(markdown, /## Contact/);
});

test("diagnosis experiments edit only pages in the frozen set, with the right roles", async () => {
  assert.throws(() => removeCompetitorFaq(baseline, "own", target), /competitor/);
  assert.throws(() => removeCompetitorFaq(baseline, "missing", target), /not in set/);
  assert.equal(whatIfListed(baseline, "list", sheet).kind, "what_if");
  assert.ok(addMissingHours(baseline, "own", sheet).set.snapshots["own~edit"]!.markdown.includes("## Hours"));

  const exp = removeCompetitorFaq(baseline, "rival", target);
  const { lift } = await runExperiment({ simulate: fakeSimulate, prompts, target, baseline, experiment: exp, options });
  assert.ok(lift.lift_points! > 0); // without the rival's FAQ, the target is named more often
});

test("a positive control that fails to lift adds a warning, not a gate", async () => {
  // A list edit the fake simulator ignores: the business is not named on it.
  const list2 = withEditedSnapshot(baseline, list, `${list.markdown}\n\n## Someone Else`, "base+noop_list");
  const result = await runFixTournament({
    simulate: fakeSimulate, prompts, target, baseline,
    candidates: [{ id: "answer_first_faq", label: "FAQ", set: withEditedSnapshot(baseline, own, (await generateRewrite(STRATEGIES.answer_first_faq, { snapshot: own, sheet })).markdown, "base+faq") }],
    negativeControl: footerControl(baseline, "own").set,
    positiveControl: { id: "pc", kind: "what_if", label: "noop", edited_snapshot_id: "list", set: list2 },
    options,
  });
  assert.equal(result.verdict!.real, true);
  assert.match(result.verdict!.warnings[0]!, /Positive control/);
});

test("lift reports coverage: errors and no-answer rows are shown, not scored", () => {
  const row = (prompt: string, status: AnswerRecord["status"], named: boolean): AnswerRecord => ({
    prompt, engine: "google_ai_mode", run: 0, businesses_mentioned_in_order: named ? [target.id] : [], cited_urls: [],
    raw_text: "", status, source: "simulated", created_at: "",
  });
  const before = [row("p0", "ok", false), row("p1", "ok", false)];
  const after = [row("p0", "ok", true), row("p1", "error", false)];
  const l = estimateLift(before, after, ["p0", "p1"], target, 100, 1);
  assert.equal(l.lift_points, 100);
  assert.deepEqual(l.coverage.after, { total: 2, scored: 1, error: 1, no_answer: 0 });
  assert.match(formatLift(l), /not scored: 0 of 2 before, 1 of 2 after/);
});

// ---------- online services (shaped like Quad) ----------

test("online service: templates pass the fact-check, JSON-LD is Organization + WebSite + Events", async () => {
  const page = snap("svc", "own_site", "# Clubhouse Test\n\nFind your clubs.", online.business_id);
  const faq = await generateRewrite(STRATEGIES.answer_first_faq, { snapshot: page, sheet: online });
  assert.deepEqual(faq.removed, []);
  assert.match(faq.markdown, /is not an official Columbia University service/);

  const events = [{ name: "Robotics Club info session", startDate: "2027-01-20T18:00", organizer: "Robotics Club", location: "Room 301" }];
  const sd = await generateRewrite(STRATEGIES.structured_data, { snapshot: page, sheet: online, events });
  const pkg = buildFixPackage(sd, online);
  assert.match(pkg.json_ld_tag!, /"@type": "Organization"/);
  assert.match(pkg.json_ld_tag!, /"@type": "Event"/);
});

test("online service: calling it official is removed, and listings it does not have are refused", async () => {
  const { removed } = factCheckRewrite("Clubhouse Test is the official Columbia club directory.", online, "");
  assert.match(removed[0]!.reasons[0]!, /not an official Columbia University service/);
  assert.deepEqual(factCheckRewrite("It is not an official Columbia site.", online, "").removed, []);
  const gbp = snap("gbp2", "google_business_profile", "x", online.business_id);
  await assert.rejects(generateRewrite(STRATEGIES.content_improvement, { snapshot: gbp, sheet: online }, async () => "x"), /own_site/);
});

test("online service with no app: app offers and unknown emails are removed, denials and the real email kept", () => {
  assert.equal(online.facts.mobile_app, false);
  const check = (t: string, original = "") => factCheckRewrite(t, online, original).removed.map((r) => r.reasons.join("; "));
  assert.match(check("Download it free on the App Store today.")[0]!, /mobile app/);
  assert.match(check("Find us on any browser + iOS.", "find us on any browser + ios.")[0]!, /mobile app/);
  assert.deepEqual(check("A mobile app is not available yet."), []);
  assert.deepEqual(check("Is there a mobile app?"), []);
  assert.deepEqual(check("No, it has no mobile app."), []);
  assert.match(check("Email hello@example.org with questions.")[0]!, /email hello@example.org/);
  assert.deepEqual(check(`Email ${online.facts.contact_email}.`), []);
});

// ---------- Claude rewriter ----------

test("rewriterFromEnv: GPT by default, Claude only when chosen, off without credentials", () => {
  assert.equal(rewriterFromEnv({}), undefined);
  assert.equal(rewriterFromEnv({ ANTHROPIC_API_KEY: "x" }), undefined); // never picks Claude silently
  assert.equal(typeof rewriterFromEnv({ OPENAI_API_KEY: "x" }), "function");
  assert.equal(rewriterFromEnv({ OPENAI_API_KEY: "x", REWRITE_LLM: "off" }), undefined);
  assert.equal(typeof rewriterFromEnv({ REWRITE_LLM: "claude" }), "function");
  assert.throws(() => rewriterFromEnv({ REWRITE_LLM: "gemini" }), /gpt, claude or off/);
});

test("gptRewriter calls Chat Completions and surfaces refusals and cut-offs", async () => {
  const bodies: any[] = [];
  const fakeFetch = (reply: unknown) =>
    (async (_url: unknown, init: any) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as typeof fetch;
  const ok = gptRewriter({ apiKey: "k", cache: false, fetchFn: fakeFetch({ choices: [{ finish_reason: "stop", message: { content: "# New" } }] }) });
  assert.equal(await ok({ system: "S", user: "U" }), "# New");
  assert.equal(bodies[0].model, "gpt-4.1");
  assert.deepEqual(bodies[0].messages, [{ role: "system", content: "S" }, { role: "user", content: "U" }]);
  const refused = gptRewriter({ apiKey: "k", cache: false, fetchFn: fakeFetch({ choices: [{ finish_reason: "stop", message: { content: null, refusal: "no" } }] }) });
  await assert.rejects(refused({ system: "S", user: "U" }), /declined/);
  const cut = gptRewriter({ apiKey: "k", cache: false, fetchFn: fakeFetch({ choices: [{ finish_reason: "length", message: { content: "x" } }] }) });
  await assert.rejects(cut({ system: "S", user: "U" }), /cut off/);
});

test("claudeRewriter sends the strategy prompt, reads text, and surfaces refusals", async () => {
  const sent: any[] = [];
  const fake = (reply: any) => ({
    beta: { messages: { create: (async (body: any) => { sent.push(body); return reply; }) as any } },
  });
  const ok = claudeRewriter({ cache: false, client: fake({ stop_reason: "end_turn", content: [{ type: "text", text: "# New page" }] }) });
  assert.equal(await ok({ system: "S", user: "U" }), "# New page");
  assert.equal(sent[0].model, "claude-opus-5-5");
  assert.equal(sent[0].system, "S");
  assert.deepEqual(sent[0].messages, [{ role: "user", content: "U" }]);
  assert.equal(sent[0].fallbacks, "default");

  const refused = claudeRewriter({ cache: false, client: fake({ stop_reason: "refusal", stop_details: { category: null }, content: [] }) });
  await assert.rejects(refused({ system: "S", user: "U" }), /declined/);
});

test("structured data goes near the top so 2a's page budget cannot clip it", async () => {
  const long = snap("own", "own_site", `# Harbor Test Kitchen\n\n${"Seafood by the river. ".repeat(200)}`, target.id);
  const r = await generateRewrite(STRATEGIES.structured_data, { snapshot: long, sheet });
  assert.ok(r.markdown.indexOf("application/ld+json") < 200);
  const pkg = buildFixPackage(r, sheet);
  assert.ok(pkg.paste_text.startsWith("# Harbor Test Kitchen\n\nSeafood"));
});

test("a rewrite much longer than the original carries a clipping warning", async () => {
  const faq = await generateRewrite(STRATEGIES.answer_first_faq, { snapshot: own, sheet });
  assert.deepEqual(faq.warnings, []); // templates insert at the top: a cut never reaches the fix
  const longer = async () => `${own.markdown}\n\n${"Seafood by the river. ".repeat(10)}`;
  const grown = await generateRewrite(STRATEGIES.content_improvement, { snapshot: own, sheet }, longer);
  assert.match(grown.warnings[0]!, /page budget/);
  const llm = async () => own.markdown;
  const same = await generateRewrite(STRATEGIES.content_improvement, { snapshot: own, sheet }, llm);
  assert.deepEqual(same.warnings, []);
});

test("fact-check removes superlatives and 'the only' claims not in the original", () => {
  const r = factCheckRewrite("Fresh fish daily. The best oysters anywhere. The only seafood spot on the river.", sheet, own.markdown);
  assert.equal(r.removed.length, 2);
  assert.equal(r.text.trim(), "Fresh fish daily.");
  assert.equal(factCheckRewrite("The best oysters anywhere.", sheet, "We serve the best oysters anywhere.").removed.length, 0);
});

test("lead sentence keeps the cuisine as written and does not double the venue word", () => {
  const s = (cuisine: string) => leadSentence({ ...sheet, cuisine });
  assert.match(s("French bistro"), /is a French bistro at/);
  assert.match(s("Italian"), /is an Italian restaurant at/);
});

test("structured data does not list vegetarian options as a cuisine", () => {
  assert.doesNotMatch(JSON.stringify(restaurantJsonLd(sheet)), /Vegetarian options/);
});

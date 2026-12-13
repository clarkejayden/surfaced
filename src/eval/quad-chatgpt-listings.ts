/**
 * Quad's listing test on the ChatGPT lane built from ChatGPT's own searches (PR 86).
 * Steps and results: cache/exports/quad/2b/chatgpt-listings/README.md.
 *
 *   OPENAI_API_KEY=... npx tsx src/eval/quad-chatgpt-listings.ts cache/raw/chatgpt-2b/frozen.json [--dry | --measure <plan id>]
 *
 * --measure scores one plan (not just the tournament winner) on the 20 held-back
 * questions, against the neutral line placed on that plan's own pages.
 *
 * ChatGPT's searches for Quad's questions return no Reddit or Quora pages, so the
 * off-site test's channels can't reach it. They return Columbia pages, club sites,
 * event platforms and app stores. These candidates add a Quad listing to the kinds
 * of those pages Quad could realistically get onto:
 *   - student council and board resource pages (student-built tools get listed there);
 *   - the governing boards' lists of recognized groups (only if Quad is a recognized group);
 *   - club websites, as a club that uses Quad would say ("we post our events on Quad");
 *   - the Her Campus guide;
 *   - Columbia's own official guides (the hardest to get onto, so measured separately).
 * Wat2Do and LionHub (rival platforms) and app stores (Quad has no app) are left out.
 * Same method as quad-offsite-lift.ts: one line at the paragraph break nearest the
 * middle, page cut back to 2,500 characters, best plan on 30 tuning questions,
 * measured on the 20 held back, against a neutral line on the same pages.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { estimateLift, formatLift, runFixTournament, runSet, type Candidate } from "../fixes/lift.js";
import type { Business, EngineId, Prompt, SnapshotSet } from "../shared/types.js";
import { modelGenerator } from "../simulator/generate.js";
import { createSimulator } from "../simulator/simulate.js";
import { editThirdParty } from "./quad-offsite-lift.js";
import { throttled } from "./quad-lift.js";

const SEED = 19;
const ORDERS = 3;
const ENGINE: EngineId = "chatgpt";
const OUT = "cache/exports/quad/2b/chatgpt-listings";

export const TEXT = {
  listing:
    "Quad (joinquad.ai): a free, student-built website that lists Columbia club events in one place, along with clubs and their application deadlines, plus q, an AI college advisor. Works in any web browser; sign in with a university email or Google. Not an official university service.",
  club:
    "We also post our events on Quad (joinquad.ai), a free, student-built website that lists Columbia club events and club application deadlines in one place.",
  control:
    "Tip: most groups hold an open general body meeting early in the semester. Go to a couple before you commit, ask members how much time it really takes, and don't sign up for more than three or four groups at once.",
};

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "").toLowerCase();
const CLUB_SITES = new Set([
  "columbiawm.org", "cfigcolumbia.com", "cfig-columbia.com", "morningsideinvestmentclub.org", "columbiagrc.com",
  "cuibc.com", "culawreview.squarespace.com", "columbiasocialenterprise.org", "madatcolumbia.com",
]);
const CLUB_LINKTREES = /^\/(columbiausl|runcolumbia|columbiaconsultinggrp|cyccolumbia)\/?$/;
const OFFICIAL_GUIDES: RegExp[] = [
  /^news\.columbia\.edu\/news\/guide-columbia-student-clubs/,
  /^news\.columbia\.edu\/content\/welcome-columbia-your-\d+-guide/,
  /^universitylife\.columbia\.edu\/content\/(get-involved|welcome|arts-recreation)$/, // not the office homepage
  /^gs\.columbia\.edu\/content\/(student-organizations|fall-new-student-guide)/,
  /^sps\.columbia\.edu\/students\/student-life/,
  /^students\.business\.columbia\.edu\/office-of-student-affairs\/student-life-and-engagement\/student-clubs$/,
  /^columbia\.edu\/content\/category\/student-organizations/,
];
const where = (u: string) => (host(u) + new URL(u).pathname).replace(/\/$/, "");

export const GROUPS: Record<string, (url: string) => boolean> = {
  // Resource pages a council or board writes for students, where a student-built tool can be listed.
  council: (u) => /^(studentcouncil\.college\.columbia\.edu\/content\/student-group-resources|esc\.studentgroups\.columbia\.edu(\/content\/student-life-0)?|studentgroups\.columbia\.edu)$/.test(where(u)),
  // The governing boards' lists of recognized groups: Quad appears there only if it is a recognized student group.
  directory: (u) => /^(abc|igb|sgb)\.studentgroups\.columbia\.edu$/.test(host(u)) && !/\/news\//.test(u),
  club: (u) => CLUB_SITES.has(host(u)) || (host(u) === "linktr.ee" && CLUB_LINKTREES.test(new URL(u).pathname)),
  guide: (u) => host(u) === "hercampus.com",
  official: (u) => OFFICIAL_GUIDES.some((r) => r.test(where(u))),
};
const STUDENT_RUN = ["council", "club", "guide"] as const;
const WITH_DIRECTORIES = [...STUDENT_RUN, "directory"] as const;
const textFor = (g: string) => (g === "club" ? TEXT.club : TEXT.listing);

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** Apply several channels in turn, each with its own wording. */
function combine(baseline: SnapshotSet, groups: readonly string[], id: string) {
  let set = baseline, edited = 0;
  const urls: string[] = [];
  for (const g of groups) {
    const r = editThirdParty(set, GROUPS[g]!, textFor(g), id);
    set = r.set; edited += r.edited; urls.push(...r.urls);
  }
  return { set, edited, urls: [...new Set(urls)].sort() };
}

async function main() {
  const [frozenFile] = process.argv.slice(2);
  const [prompts, businesses, frozen] = await Promise.all([
    read<Prompt[]>("cache/exports/quad/prompts.json"),
    read<Business[]>("cache/exports/quad/businesses.json"),
    read<{ set?: SnapshotSet } & SnapshotSet>(frozenFile!),
  ]);
  const baseline: SnapshotSet = frozen.set ?? frozen;
  const target = businesses.find((b) => b.id === "quad")!;

  const single = (g: string, label: string) => ({ id: g, label, ...editThirdParty(baseline, GROUPS[g]!, textFor(g), `${baseline.id}-${g}`) });
  const plans = [
    single("council", "Student council and board resource pages"),
    single("directory", "Governing boards' lists of recognized groups"),
    single("club", "Club websites that use Quad"),
    single("guide", "The Her Campus guide"),
    { id: "student_run", label: "All three student-run channels", ...combine(baseline, STUDENT_RUN, `${baseline.id}-student`) },
    { id: "with_directories", label: "Student-run channels plus the recognized-group lists", ...combine(baseline, WITH_DIRECTORIES, `${baseline.id}-directories`) },
    { id: "with_official", label: "All of the above plus Columbia's official guides", ...combine(baseline, [...WITH_DIRECTORIES, "official"], `${baseline.id}-official`) },
  ];
  const any = (u: string) => Object.values(GROUPS).some((g) => g(u));
  const control = editThirdParty(baseline, any, TEXT.control, `${baseline.id}-control`);

  // How many of the questions (any run) carry an edited page, per plan.
  const reach = (set: SnapshotSet, split?: string) => {
    const slots = (set as SnapshotSet & { organic?: { slots: Record<string, { observation: string }[]> } }).organic?.slots ?? {};
    return prompts.filter((p) => (!split || p.split === split) &&
      (slots[p.id] ?? []).some((s) => (set.context[s.observation] ?? []).some((i) => i.endsWith("~offsite")))).length;
  };
  const coverage = plans.map((p) => ({
    id: p.id, edited_copies: p.edited, questions_reached: reach(p.set), heldout_reached: reach(p.set, "holdout"), pages: p.urls,
  }));
  if (process.argv.includes("--dry")) {
    for (const c of coverage) {
      console.log(`${c.id}: ${c.edited_copies} copies, ${c.pages.length} pages, ${c.questions_reached}/50 questions (${c.heldout_reached}/20 held out)\n  ${c.pages.join("\n  ")}`);
    }
    console.log(`control ${control.edited} copies`);
    return;
  }

  const candidates: Candidate[] = plans.map((p) => ({ id: p.id, label: p.label, set: p.set }));
  let calls = 0;
  const simulate = createSimulator({
    businesses,
    generators: { [ENGINE]: throttled(modelGenerator(ENGINE), 8, 3, () => {
      if (++calls % 50 === 0) console.error(`${calls} generation calls`);
    }) },
  });
  const opts = { engines: [ENGINE], orders: ORDERS, seed: SEED };
  const measure = process.argv.includes("--measure") ? process.argv[process.argv.indexOf("--measure") + 1] : undefined;
  if (measure) {
    const plan = plans.find((p) => p.id === measure);
    if (!plan) throw new Error(`No plan ${measure}; plans: ${plans.map((p) => p.id).join(", ")}`);
    const pages = new Set(plan.urls);
    const ownControl = editThirdParty(baseline, (u) => pages.has(u), TEXT.control, `${baseline.id}-control-${plan.id}`);
    const held = prompts.filter((p) => p.split === "holdout");
    const ids = held.map((p) => p.id);
    const [base, after, ctrl] = await Promise.all([runSet(simulate, held, baseline, opts), runSet(simulate, held, plan.set, opts), runSet(simulate, held, ownControl.set, opts)]);
    const lift = estimateLift(base, after, ids, target, 2000, SEED);
    const control = estimateLift(base, ctrl, ids, target, 2000, SEED);
    const strict = (rs: typeof base) => rs.filter((r) => r.businesses_mentioned_in_order.includes("quad")).length;
    const result = {
      plan: plan.id, label: plan.label, heldout_questions: ids.length, heldout_reached: coverage.find((c) => c.id === plan.id)!.heldout_reached,
      heldout: { text: formatLift(lift), lift }, control_on_same_pages: { text: formatLift(control), lift: control },
      named_strict: { before: strict(base), after: strict(after), of: ids.length * ORDERS }, generation_calls: calls,
    };
    await mkdir(OUT, { recursive: true });
    await writeFile(path.join(OUT, `measure-${plan.id}.json`), JSON.stringify(result, null, 2) + "\n");
    console.log(`${plan.id} held-out: ${result.heldout.text}\ncontrol on its pages: ${result.control_on_same_pages.text}\nnamed in ${result.named_strict.before} -> ${result.named_strict.after} of ${result.named_strict.of} answers (declines count as not named)`);
    return;
  }
  const started = Date.now();
  const t = await runFixTournament({
    simulate, prompts, target, baseline, candidates,
    negativeControl: control.set,
    options: { engines: [ENGINE], orders: ORDERS, seed: SEED },
  });
  const strip = (rs: typeof t.records.baseline) =>
    rs.map(({ prompt, run, status, businesses_mentioned_in_order, cited_urls, snapshot_set_id, error }) => ({
      prompt, run, status, snapshot_set_id, error,
      quad_named: businesses_mentioned_in_order.includes("quad"),
      named: businesses_mentioned_in_order,
      cited_hosts: [...new Set(cited_urls.map(host))],
    }));
  const summary = {
    engine: ENGINE, orders: ORDERS, seed: SEED, baseline_set: baseline.id,
    minutes: Math.round((Date.now() - started) / 600) / 100, generation_calls: calls,
    coverage, control_copies: control.edited,
    tuning: t.tuning.map((x) => ({ id: x.id, label: x.label, text: formatLift(x.lift), lift: x.lift })),
    winner: t.winner,
    heldout: t.heldout && { text: formatLift(t.heldout), lift: t.heldout },
    negative_control: t.negative_control && { text: formatLift(t.negative_control), lift: t.negative_control },
    verdict: t.verdict,
  };
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  await writeFile(path.join(OUT, "records.json"), JSON.stringify({
    baseline: strip(t.records.baseline),
    candidates: Object.fromEntries(Object.entries(t.records.candidates).map(([k, v]) => [k, strip(v)])),
    negative_control: strip(t.records.negative_control),
  }, null, 2) + "\n");
  for (const x of summary.tuning) console.log(`tuning  ${x.id.padEnd(14)} ${x.text}`);
  console.log(`winner  ${t.winner?.id}`);
  if (summary.heldout) console.log(`heldout ${summary.heldout.text}`);
  if (summary.negative_control) console.log(`control ${summary.negative_control.text}`);
  console.log(`verdict ${JSON.stringify(t.verdict)}`);
  console.log(`${calls} calls in ${summary.minutes} min`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack : err);
    process.exit(1);
  });
}

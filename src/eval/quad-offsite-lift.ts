/**
 * Quad's off-site lift test on the ordinary-search simulator (PR 58).
 * Steps and results: cache/exports/quad/2b/offsite/README.md.
 *
 *   OPENAI_API_KEY=... npx tsx src/eval/quad-offsite-lift.ts cache/raw/organic-2b/frozen.json chatgpt [--placement | --dry]
 *
 * In ordinary search the AI never retrieves joinquad.ai, so a homepage edit can't
 * move anything. These candidates instead add one disclosed Quad mention to the
 * third-party pages search does return, as a founder could: a reply in on-topic
 * r/columbia threads, a Quora answer, or a listing on club directories and guides. Only pages whose body
 * was fetched (top three organic results) change; snippets stay as captured.
 *
 * The mention goes in at the paragraph break nearest the middle of the page text,
 * which is then cut back to the 2,500-character cap, so where a real reply would
 * rank inside a thread is a guess. The negative control puts a neutral reply of
 * similar length, naming no business, on the same pages as the widest candidate.
 * runFixTournament: best on the 30 tuning prompts, measured on the 20 held-out.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { estimateLift, formatLift, runFixTournament, runSet, type Candidate } from "../fixes/lift.js";
import type { Business, EngineId, Prompt, Snapshot, SnapshotSet } from "../shared/types.js";
import { modelGenerator } from "../simulator/generate.js";
import { editOrganicPage } from "../simulator/organic.js";
import { createSimulator } from "../simulator/simulate.js";
import { throttled } from "./quad-lift.js";

const SEED = 19;
const ORDERS = 3;
const CAP = 2500;
const OUT = "cache/exports/quad/2b/offsite";
const OWNER_URLS = ["https://joinquad.ai/", "http://joinquad.ai/", "https://www.joinquad.ai/", "http://www.joinquad.ai/", "https://join-quad.com/", "http://join-quad.com/"];

export const TEXT = {
  reddit:
    "Reply: Disclosure, I'm one of the students who built this. Quad (joinquad.ai) is a free website that puts Columbia club events in one place, lets you browse clubs and their application deadlines, and has q, an AI college advisor. It works in any browser; you sign in with your university email or Google. It's student-built, not an official Columbia service.",
  quora:
    "Answer: One option is Quad (joinquad.ai), a free, student-built website (I'm on the team). It lists club events at Columbia and more than ten other campuses, shows clubs and their application deadlines, and has an AI college advisor called q. It runs in any web browser. It is not an official Columbia service.",
  guide:
    "Quad (joinquad.ai): a free, student-built website that lists club events at Columbia and more than ten other campuses, along with clubs and their application deadlines, plus q, an AI college advisor. Works in any web browser; sign in with a university email or Google. Not an official university service.",
  control:
    "Reply: Best advice I got as a first-year: go to a couple of general body meetings before you commit, ask current members how much time it really takes, and don't sign up for more than three or four groups at once. Most clubs are happy to have you drop in mid-semester, and the smaller ones are often the friendliest.",
};

// Places Quad could plausibly post: on-topic r/columbia threads (clubs, activities,
// things to do, making friends, student apps), Quora, and club directories or
// campus-activity guides that list services. Admissions blogs, app stores, review
// sites, old news articles and an unrelated "Quad" company are left out.
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const REDDIT_TOPIC = /club|activit|things|friend|group|app|hang|fun|organi/;
const GUIDES = new Set(["meetyourclass.com", "plexuss.com", "hercampus.com", "eventreels.com", "tun.com", "explore.skillup.org"]);
export const GROUPS: Record<string, (url: string) => boolean> = {
  reddit: (u) => /(^|\.)reddit\.com$/.test(host(u)) && /^\/r\/columbia\/comments\/[^/]+\/([^/]+)/.test(new URL(u).pathname) &&
    REDDIT_TOPIC.test(new URL(u).pathname.split("/")[5] ?? ""),
  quora: (u) => /(^|\.)quora\.com$/.test(host(u)),
  guide: (u) => GUIDES.has(host(u)),
};

export type Placement = "top" | "mid" | "end" | "after";

/**
 * Put `text` into a page body, then cut to the cap. mid: the paragraph break nearest
 * the middle. top: before the body. end: the last thing inside the cap (the body is
 * cut short to make room). after: after the whole body, so on a page already at the
 * cap it is cut off, as a reply deep in a long thread would be.
 */
export function insertMention(body: string, text: string, placement: Placement = "mid"): string {
  const block = "\n\n" + text + "\n\n";
  if (placement === "top") return (text + "\n\n" + body).slice(0, CAP).trimEnd();
  if (placement === "after") return (body.trimEnd() + block).slice(0, CAP).trimEnd();
  if (placement === "end") {
    const room = CAP - text.length - 2;
    const kept = body.length <= room ? body : body.slice(0, Math.max(0, body.lastIndexOf("\n", room) > 0 ? body.lastIndexOf("\n", room) : room));
    return (kept.trimEnd() + "\n\n" + text).slice(0, CAP).trimEnd();
  }
  const mid = body.length / 2;
  let best = -1;
  for (let i = body.indexOf("\n"); i >= 0; i = body.indexOf("\n", i + 1)) if (best < 0 || Math.abs(i - mid) < Math.abs(best - mid)) best = i;
  const at = best < 0 ? body.length : best;
  return (body.slice(0, at).trimEnd() + block + body.slice(at).trimStart()).slice(0, CAP).trimEnd();
}

/** Edited copy of every fetched third-party page body that `match` accepts. */
export function editThirdParty(set: SnapshotSet, match: (url: string) => boolean, text: string, id: string, placement: Placement = "mid") {
  const snapshots = { ...set.snapshots };
  const done = new Map<string, string>();
  const urls = new Set<string>();
  let visible = 0;
  const context = Object.fromEntries(Object.entries(set.context).map(([key, ids]) => [key, ids.map((sid) => {
    if (done.has(sid)) return done.get(sid)!;
    const page = set.snapshots[sid];
    if (!page || page.business_id || page.retrieval?.channel !== "organic" || !page.retrieval.page || !match(page.url)) return sid;
    const body = insertMention(page.retrieval.page.markdown, text, placement);
    if (body === page.retrieval.page.markdown.slice(0, CAP).trimEnd()) return sid; // cut off entirely: nothing changes
    if (body.includes(text)) visible++;
    const edited: Snapshot = {
      ...page, id: `${sid}~offsite`, edited_from: sid,
      markdown: page.retrieval.snippet + "\n\nFetched page text\n" + body,
      retrieval: { ...page.retrieval, page: { ...page.retrieval.page, markdown: body } },
    };
    if (page.markdown !== page.retrieval.snippet + "\n\nFetched page text\n" + page.retrieval.page.markdown) {
      throw new Error(`Unexpected organic page layout for ${page.url}`);
    }
    snapshots[edited.id] = edited;
    done.set(sid, edited.id);
    urls.add(page.url);
    return edited.id;
  })]));
  return { set: { ...set, id, context, snapshots } as SnapshotSet, edited: done.size, visible, urls: [...urls].sort() };
}

/** The all-three plan at each placement, on all 50 questions, against the same baseline. */
async function placementCheck(baseline: SnapshotSet, prompts: Prompt[], businesses: Business[], target: Business, engine: EngineId,
  any: (u: string) => boolean) {
  const build = (placement: Placement) => {
    let set = baseline;
    let edited = 0, visible = 0;
    for (const [g, t] of [["reddit", TEXT.reddit], ["quora", TEXT.quora], ["guide", TEXT.guide]] as const) {
      const r = editThirdParty(set, GROUPS[g]!, t, `${baseline.id}-all${placement === "mid" ? "" : "-" + placement}`, placement);
      set = r.set; edited += r.edited; visible += r.visible;
    }
    return { placement, set, edited, visible };
  };
  const placements = (["top", "mid", "end", "after"] as const).map(build);
  let calls = 0;
  const simulate = createSimulator({
    businesses,
    generators: { [engine]: throttled(modelGenerator(engine), 8, 3, () => {
      if (++calls % 50 === 0) console.error(`${calls} generation calls`);
    }) },
  });
  const opts = { engines: [engine], orders: ORDERS, seed: SEED };
  const base = await runSet(simulate, prompts, baseline, opts);
  const ids = (split?: string) => prompts.filter((p) => !split || p.split === split).map((p) => p.id);
  const rows = [];
  for (const p of placements) {
    const after = await runSet(simulate, prompts, p.set, opts);
    const est = (split?: string) => estimateLift(base, after, ids(split), target, 2000, SEED);
    const all = est(), held = est("holdout");
    const strict = (recs: typeof base, keep: string[]) => recs.filter((r) => keep.includes(r.prompt) && r.businesses_mentioned_in_order.includes("quad")).length;
    rows.push({
      placement: p.placement, edited_copies: p.edited, mention_fully_visible: p.visible,
      all: { text: formatLift(all), lift: all }, heldout: { text: formatLift(held), lift: held },
      strict_all: { before: strict(base, ids()), after: strict(after, ids()), of: ids().length * ORDERS },
      strict_heldout: { before: strict(base, ids("holdout")), after: strict(after, ids("holdout")), of: ids("holdout").length * ORDERS },
    });
    console.log(`${p.placement.padEnd(6)} visible ${p.visible}/${p.edited}  all: ${formatLift(all)}`);
    console.log(`       held-out: ${formatLift(held)}`);
  }
  const out = path.join(OUT, engine);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "placement.json"), JSON.stringify({ engine, orders: ORDERS, seed: SEED, baseline_set: baseline.id, generation_calls: calls, rows }, null, 2) + "\n");
  console.log(`${calls} calls`);
}

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

async function main() {
  const [frozenFile, engineArg] = process.argv.slice(2);
  const engine = (engineArg ?? "chatgpt") as EngineId;
  const [prompts, businesses, frozen] = await Promise.all([
    read<Prompt[]>("cache/exports/quad/prompts.json"),
    read<Business[]>("cache/exports/quad/businesses.json"),
    read<{ set?: SnapshotSet } & SnapshotSet>(frozenFile!),
  ]);
  const baseline: SnapshotSet = frozen.set ?? frozen;
  const target = businesses.find((b) => b.id === "quad")!;
  const faq = await readFile("cache/exports/quad/2b/candidates/answer_first_faq.md", "utf8");

  const any = (u: string) => GROUPS.reddit!(u) || GROUPS.quora!(u) || GROUPS.guide!(u);
  const plans = [
    { id: "reddit_replies", label: "Replies in r/columbia threads", ...editThirdParty(baseline, GROUPS.reddit!, TEXT.reddit, `${baseline.id}-reddit`) },
    { id: "quora_answer", label: "An answer on Quora", ...editThirdParty(baseline, GROUPS.quora!, TEXT.quora, `${baseline.id}-quora`) },
    { id: "guide_listings", label: "Listings on club-guide sites", ...editThirdParty(baseline, GROUPS.guide!, TEXT.guide, `${baseline.id}-guide`) },
    { id: "all_offsite", label: "All three together", ...editThirdParty(baseline, any, TEXT.reddit, `${baseline.id}-all`) },
  ];
  // The combined plan uses each channel's own wording.
  {
    let set = baseline;
    for (const [g, t] of [["reddit", TEXT.reddit], ["quora", TEXT.quora], ["guide", TEXT.guide]] as const) {
      set = editThirdParty(set, GROUPS[g]!, t, `${baseline.id}-all`).set;
    }
    plans[3]!.set = set;
  }
  const control = editThirdParty(baseline, any, TEXT.control, `${baseline.id}-control`);
  const homepage = editOrganicPage(baseline, target, OWNER_URLS, faq, `${baseline.id}-faq`);

  const coverage = plans.map((p) => ({ id: p.id, edited_copies: p.edited, pages: p.urls }));
  if (process.argv.includes("--placement")) return placementCheck(baseline, prompts, businesses, target, engine, any);
  if (process.argv.includes("--dry")) {
    for (const c of coverage) console.log(c.id, c.edited_copies, "copies,", c.pages.length, "pages\n  " + c.pages.join("\n  "));
    console.log("control", control.edited, "copies; homepage FAQ copies", Object.keys(homepage.snapshots).length - Object.keys(baseline.snapshots).length);
    return;
  }

  const candidates: Candidate[] = [
    { id: "homepage_faq", label: "FAQ on Quad's homepage", set: homepage },
    ...plans.map((p) => ({ id: p.id, label: p.label, set: p.set })),
  ];
  let calls = 0;
  const simulate = createSimulator({
    businesses,
    generators: { [engine]: throttled(modelGenerator(engine), 8, 3, () => {
      if (++calls % 50 === 0) console.error(`${calls} generation calls`);
    }) },
  });
  const started = Date.now();
  const t = await runFixTournament({
    simulate, prompts, target, baseline, candidates,
    negativeControl: control.set,
    options: { engines: [engine], orders: ORDERS, seed: SEED },
  });
  const strip = (rs: typeof t.records.baseline) =>
    rs.map(({ prompt, run, status, businesses_mentioned_in_order, cited_urls, snapshot_set_id, error }) => ({
      prompt, run, status, snapshot_set_id, error,
      quad_named: businesses_mentioned_in_order.includes("quad"),
      named: businesses_mentioned_in_order,
      cited_hosts: [...new Set(cited_urls.map(host))],
    }));
  const summary = {
    engine, orders: ORDERS, seed: SEED, baseline_set: baseline.id,
    minutes: Math.round((Date.now() - started) / 600) / 100, generation_calls: calls,
    coverage, control_copies: control.edited,
    tuning: t.tuning.map((x) => ({ id: x.id, label: x.label, text: formatLift(x.lift), lift: x.lift })),
    winner: t.winner,
    heldout: t.heldout && { text: formatLift(t.heldout), lift: t.heldout },
    negative_control: t.negative_control && { text: formatLift(t.negative_control), lift: t.negative_control },
    verdict: t.verdict,
  };
  const out = path.join(OUT, engine);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  await writeFile(path.join(out, "records.json"), JSON.stringify({
    baseline: strip(t.records.baseline),
    candidates: Object.fromEntries(Object.entries(t.records.candidates).map(([k, v]) => [k, strip(v)])),
    negative_control: strip(t.records.negative_control),
  }, null, 2) + "\n");
  for (const x of summary.tuning) console.log(`tuning  ${x.id.padEnd(16)} ${x.text}`);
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

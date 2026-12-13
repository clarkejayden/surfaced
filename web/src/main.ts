/**
 * Surfaced owner dashboard: start page, checking screen and results.
 *
 * One design language throughout: white, General Sans, 1px hairlines, 10px
 * tiles and pill buttons. Lavender marks the next step; violet marks "you".
 * The results view is laid out like a calm finance app (rail, search bar,
 * greeting, tiles, tables). The start page uses the same parts, a live
 * preview of the real Pastis report, and unDraw illustrations (MIT).
 */
import "./fonts.css";
import "./styles.css";
import type { AnswerView, Count, DashboardData, FixView, Insight } from "../../src/pipeline/dashboard.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getReport, getSample, simulateChange, startRun } from "./api.js";
import { esc, renderMarkdown } from "./md.js";
import { mountActivity } from "./activity-view.js";
import { mountPlan } from "./plan-view.js";
import { countTo, growBars, lift, progressTo, reveal, sheetIn, tactile, wordsIn } from "./motion.js";

const app = document.getElementById("app")!;
const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };

const pct = (c: Count) => (c.rate === null ? "–" : `${Math.round(c.rate * 100)}%`);
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function verdict(rate: number | null): { word: string; line: string } {
  if (rate === null) return { word: "Not measured", line: "No answers came back to score." };
  if (rate === 0) return { word: "Not recommended yet", line: "AI doesn't suggest you yet when guests ask what's nearby." };
  if (rate < 0.2) return { word: "Rarely recommended", line: "Most of the time, AI sends guests somewhere else." };
  if (rate < 0.4) return { word: "Sometimes recommended", line: "You're in the conversation, but not the first name AI reaches for." };
  if (rate < 0.6) return { word: "Often recommended", line: "AI suggests you regularly. A few gaps are worth closing." };
  return { word: "A local favourite", line: "AI recommends you in most answers. Keep your facts fresh." };
}


// ---------------------------------------------------------------------------
// Icons: simple line icons on a 24px grid, drawn here.

const ICON: Record<string, string> = {
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  rank: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".8"/><circle cx="4.5" cy="12" r=".8"/><circle cx="4.5" cy="18" r=".8"/>',
  quote: '<path d="M5 17c0-4 1-7 5-9M14 17c0-4 1-7 5-9"/><path d="M5 17h4v-4H5zM14 17h4v-4h-4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.2v.3"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
};
const icon = (name: string, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] ?? ICON.spark}</svg>`;

function fixIcon(f: FixView): string {
  const t = `${f.title} ${f.where}`.toLowerCase();
  if (/hour|late|open|time/.test(t)) return "clock";
  if (/menu|dish|price/.test(t)) return "list";
  if (/list|guide|press|editor|article/.test(t)) return "quote";
  if (/review|rating/.test(t)) return "star";
  if (/google|profile|map/.test(t)) return "pin";
  if (/site|website|page|schema/.test(t)) return "globe";
  return "spark";
}

const INSIGHT_ICON: Record<Insight["kind"], string> = {
  never_named: "alert",
  top_rival: "rank",
  cited_lists: "quote",
  own_site: "globe",
  engine_gap: "swap",
};

/** The Surfaced wordmark: the S sits in its lavender tile (logo: web/public/media/surfaced.jpg). */
const brand = () => `<div class="brand"><span class="mark">S</span>urfaced</div>`;

// ---------------------------------------------------------------------------
// Start. Same language as the app: white, General Sans, hairlines, 10px tiles,
// lavender for the next step and violet only for "you". Illustrations are
// unDraw (MIT), recoloured to the brand palette.

/** Illustrations below the fold load lazily; the hero one loads first (it's the largest thing on screen). */
const ill = (name: string, alt = "", eager = false) =>
  `<img class="ill" src="/illustrations/${name}.svg" alt="${alt}" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} />`;

/** The site's top bar: the app's hairline bar, with the brand and one CTA. */
function siteBar(opts: { links?: boolean; cta?: boolean } = {}) {
  return `<header class="site-bar"><div class="sb-in">
    <a class="sb-brand" href="/">${brand()}</a>
    ${opts.links ? `<nav class="sb-links"><a href="#how">How it works</a><a href="#preview">Sample results</a><a href="?report=pastis">Real report: Pastis</a></nav>` : ""}
    ${opts.cta ? `<button class="pill-btn dark" id="nav-check">Check my business</button>` : ""}
  </div></header>`;
}

// Questions guests really ask (from the Pastis prompt set).
const ASKS = [
  "date night restaurants in the Meatpacking District",
  "cheap eats in the Meatpacking District open late",
  "restaurants for a group of 8 in the Meatpacking District",
  "quick lunch spots in the Meatpacking District",
  "bars in the Meatpacking District open late",
  "date night restaurants in the Meatpacking District quiet enough to talk",
  "restaurants for a group of 8 in the Meatpacking District that take reservations",
  "cheap eats in the Meatpacking District with vegetarian options",
];

function renderStart(error?: string) {
  document.body.className = "site";
  app.innerHTML = `
  ${siteBar({ links: true, cta: true })}
  <main>
    <section class="s-hero">
      <div class="s-hero-t">
        <a class="s-tag" href="?report=pastis"><span>New</span>Real report: Pastis, 150 Google AI answers ${icon("arrow", "ic xs")}</a>
        <h1>Be the place<br/>AI recommends.</h1>
        <p class="s-lead">Guests now ask Google and ChatGPT where to eat. Surfaced shows what they hear about you, who gets picked instead, and what to change.</p>
        <form id="start-form" class="s-form" autocomplete="off">
          <label><span>Restaurant or bar</span><input id="biz" name="business" placeholder="e.g. Pastis" required /></label>
          <label><span>Website, optional</span><input id="site" name="website" placeholder="yourplace.com" /></label>
          <button class="pill-btn lav" type="submit">Check my business</button>
        </form>
        ${error ? `<p class="s-error">${icon("alert", "ic sm")} ${esc(error)}</p>` : ""}
        <p class="s-meta">Free · About two minutes · Nothing is published</p>
        <label class="s-full"><input type="checkbox" id="full" form="start-form" /><span><b>Full audit</b> · all 50 questions on Google AI Mode and ChatGPT, 3 runs each · about 8 minutes</span></label>
      </div>
      <div class="s-hero-art">${ill("location-search", "Someone searching a map for a place to eat", true)}</div>
    </section>

    <section class="s-asks" aria-label="Questions guests ask">
      <div class="marquee"><div class="mq-track">${[...ASKS, ...ASKS].map((q) => `<span class="ask">${icon("chat", "ic xs")}${esc(q)}</span>`).join("")}</div></div>
    </section>

    <section class="s-preview" id="preview">
      <div class="s-head">
        <p class="s-eyebrow">Sample results</p>
        <h2>One page. What AI says, who it picks, what to fix.</h2>
      </div>
      <a class="window" href="?report=pastis" aria-label="Open the real Pastis report">
        <div class="w-bar"><i></i><i></i><i></i><span>surfaced · Pastis</span></div>
        <div class="w-body" id="w-body">${previewBody(null)}</div>
      </a>
      <p class="s-cap">Real data: 50 guest questions asked 3 times on Google AI Mode. <a href="?report=pastis">Open the full report</a></p>
    </section>

    <section class="s-how" id="how">
      <div class="s-head">
        <p class="s-eyebrow">How it works</p>
        <h2>Three steps, about two minutes.</h2>
      </div>
      <div class="s-steps">
        ${[
          ["chat-with-ai", "01", "We ask what your guests ask.", "Dozens of real questions on Google AI Mode and ChatGPT, written for your neighbourhood."],
          ["detailed-answer", "02", "You see who gets picked, and why.", "Every answer, every place named, and the sources AI trusted over you."],
          ["business-shop", "03", "You fix it, and test before you ship.", "Correct wrong facts, then preview how a change to your site moves the answers."],
        ]
          .map(
            ([img, n, h, p]) => `<article class="s-step">
          <div class="s-art">${ill(img!)}</div>
          <span class="s-n">${n}</span><h3>${h}</h3><p>${p}</p>
        </article>`,
          )
          .join("")}
      </div>
    </section>

    <section class="s-for">
      <div class="s-for-art">
        <div class="fa a1">${ill("chef")}</div>
        <div class="fa a2">${ill("eating-together")}</div>
        <div class="fa a3">${ill("barista")}</div>
      </div>
      <div class="s-for-t">
        <p class="s-eyebrow">Built for restaurants and bars</p>
        <h2>You run the room. We watch what AI says about it.</h2>
        <ul class="s-list">
          <li>${icon("check", "ic sm")}<span><b>Plain answers.</b> How often you're recommended, in one sentence.</span></li>
          <li>${icon("check", "ic sm")}<span><b>Your real rivals.</b> The places AI names instead of you, nearby.</span></li>
          <li>${icon("check", "ic sm")}<span><b>Facts AI gets wrong.</b> Hours, prices, dress code, flagged for you to confirm.</span></li>
        </ul>
      </div>
    </section>

    <section class="s-cta">
      <div class="s-cta-in">
        <div><h2>Find out what AI tells your guests.</h2><p>Free, about two minutes, nothing is published.</p></div>
        <button class="pill-btn dark" id="closer-check">Check my business</button>
      </div>
    </section>
  </main>
  <footer class="s-foot">
    ${brand()}
    <span>Made in New York for the Meatpacking District.</span>
    <span>Illustrations: <a href="https://undraw.co" rel="noopener">unDraw</a> (MIT)</span>
  </footer>`;

  const focusForm = () => {
    document.querySelector(".s-form")!.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("biz")!.focus({ preventScroll: true });
  };
  document.getElementById("nav-check")!.addEventListener("click", focusForm);
  document.getElementById("closer-check")!.addEventListener("click", focusForm);
  document.getElementById("start-form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const business = (document.getElementById("biz") as HTMLInputElement).value.trim();
    let website = (document.getElementById("site") as HTMLInputElement).value.trim();
    if (website && !/^https?:\/\//.test(website)) website = `https://${website}`;
    const full = (document.getElementById("full") as HTMLInputElement).checked;
    if (business) void runLive(business, website || undefined, false, full ? "full" : "fast");
  });
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="?sample"]'))
    a.addEventListener("click", (e) => {
      e.preventDefault();
      void runLive("Harbor Test Kitchen", undefined, true);
    });

  // Fill the preview with the real Pastis report; keep the skeleton if it can't load.
  getReport("pastis")
    .then((d) => {
      const body = document.getElementById("w-body");
      if (!body) return;
      body.innerHTML = previewBody(d);
      growBars(".w-bars b", body);
    })
    .catch(() => {});

  wordsIn(document.querySelector(".s-hero h1"));
  reveal(".s-tag, .s-lead, .s-form, .s-meta, .s-hero-art, .s-preview .s-head, .window, .s-how .s-head, .s-steps, .s-for-art, .s-for-t, .s-cta-in");
  tactile(".pill-btn");
}

/** The app in miniature: greeting sentence, three tiles, who gets picked. */
function previewBody(d: DashboardData | null): string {
  if (!d) return `<div class="w-skel"><i></i><i></i><div><b></b><b></b><b></b></div></div>`;
  const v = d.visibility.mention;
  const me = d.business.name;
  const ladder = d.ladder.slice(0, 5);
  const max = Math.max(1, ...ladder.map((l) => l.count));
  const top = d.ladder.find((l) => !l.is_target);
  const pos = d.ladder.findIndex((l) => l.is_target) + 1;
  return `
    <div class="w-rail"><span class="mark">S</span>${["pie", "chat", "rank", "check", "spark"].map((i, n) => `<span class="${n ? "" : "on"}">${icon(i, "ic xs")}</span>`).join("")}</div>
    <div class="w-main">
      <p class="w-hello">AI recommended <b>${esc(me)}</b> in ${v.count} of ${v.of} searches.${top ? ` ${esc(top.name)} was recommended in ${top.count}.` : ""}</p>
      <div class="w-tiles">
        <div class="w-tile me"><span>Recommended</span><b>${pct(v)}</b><small>${v.count} of ${v.of}</small></div>
        <div class="w-tile"><span>Most recommended nearby</span><b>${esc(top?.name ?? "–")}</b><small>${top ? `${top.count} times` : ""}</small></div>
        <div class="w-tile"><span>Your place nearby</span><b>#${pos || "–"}</b><small>of ${d.ladder.length}</small></div>
      </div>
      <div class="w-bars">${ladder
        .map((l) => `<div class="${l.is_target ? "me" : ""}"><span>${esc(l.name)}</span><i><b style="width:${(l.count / max) * 100}%"></b></i><em>${l.count}</em></div>`)
        .join("")}</div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Checking: a live agent feed (activity-view.ts). The owner watches each AI
// answer arrive with who it named and which sites it cited, and the findings
// add up beside it, so the two minutes show results instead of a spinner.

async function runLive(business: string, website?: string, sample = false, mode: "fast" | "full" = "fast") {
  document.body.className = "site";
  app.innerHTML = `
  ${siteBar()}
  <main class="checking live">
    <header class="ck-h">
      <h1>Checking ${esc(business)}</h1>
      <p class="hero-sub">${
        mode === "full"
          ? "Full audit: all 50 guest questions on Google AI Mode and ChatGPT, three times each. About 8 minutes; findings show up as they come in."
          : "We're asking Google AI Mode what guests near you ask. Findings show up as they come in."
      }</p>
    </header>
    <div class="ck-grid" id="ck"></div>
  </main>`;
  wordsIn(document.querySelector(".checking h1"));
  const feed = mountActivity(document.getElementById("ck")!, business);
  try {
    const { run_id } = await startRun(business, { website, sample, mode });
    const data = await followRun(run_id, feed.onEvent);
    feed.finish(true);
    await new Promise((r) => setTimeout(r, 1600));
    renderDashboard(data);
  } catch (err) {
    feed.finish(false);
    renderStart(err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Results. Midday-like clarity, Surfaced identity (lavender next step, violet "you"): a white canvas with a thin icon rail, one search
// bar, a greeting with the one sentence that matters, a few quick actions, a
// grid of calm square tiles, then plain tables with hairline rows. Detail
// opens in a sheet from the right. One accent colour, used only for "you".

const RAIL: Array<[string, string, string]> = [
  ["top", "pie", "Overview"],
  ["answers", "chat", "What AI says"],
  ["rank", "rank", "Who gets picked"],
  ["facts", "check", "Your facts"],
  ["fixes", "spark", "Fixes"],
];

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function renderDashboard(d: DashboardData) {
  document.body.className = "app";
  const v = d.visibility;
  const me = d.business.name;
  const top = d.ladder.find((l) => !l.is_target);
  const myPos = d.ladder.findIndex((l) => l.is_target) + 1;
  const fixes = d.fixes ?? [];
  const best = fixes.find((f) => f.id === d.simulation?.fix_id) ?? fixes.find((f) => !f.what_if);
  const wrong = d.accuracy?.items.filter((i) => i.label !== "correct") ?? [];
  const when = d.source === "sample" ? "Sample report" : new Date(d.generated_at).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const sim = best && d.simulation?.fix_id === best.id ? d.simulation : undefined;

  const tile = (href: string, label: string, value: string, sub: string, cls = "") =>
    `<a class="tile ${cls}" href="#${href}"><span class="t-l">${label}</span><span class="t-v">${value}</span><span class="t-s">${sub}</span></a>`;

  app.innerHTML = `
  <aside class="rail">
    <a class="rail-logo" href="#top" title="Surfaced"><span class="mark">S</span></a>
    <nav>${RAIL.map(([id, ic, label]) => `<a href="#${id}" data-rail="${id}" title="${label}" aria-label="${label}">${icon(ic, "ic sm")}</a>`).join("")}</nav>
    <button class="rail-new" id="again" title="New check" aria-label="New check">${icon("arrow", "ic sm")}</button>
  </aside>

  <div class="canvas">
    <header class="topbar">
      <label class="find">${icon("spark", "ic xs")}<input id="find" placeholder="Find a question, a place or a source…" autocomplete="off" /><kbd>⌘K</kbd></label>
      <div class="top-r">
        ${d.source === "sample" ? `<span class="badge">Sample data</span>` : ""}
        <span class="who" title="${esc(me)}">${esc(initials(me))}</span>
      </div>
    </header>

    <main class="home" id="top">
      <section class="hello">
        <h1>${greeting()}</h1>
        <p class="hello-s" id="hello-s">AI recommended <b>${esc(me)}</b> in <b class="num">${v.mention.count} of ${v.mention.of}</b> searches${top ? `. ${esc(top.name)} was recommended in <b class="num">${top.count}</b>` : ""}.</p>
        <p class="hello-m">${esc(cap(d.area))} · ${when}</p>

        <div class="actions">
          <a class="act" href="#answers">${icon("chat", "ic xs")} Read the answers</a>
          <a class="act" href="#rank">${icon("rank", "ic xs")} Compare with ${top ? esc(top.name) : "rivals"}</a>
          ${wrong.length ? `<a class="act" href="#facts">${icon("alert", "ic xs")} Fix ${wrong.length} wrong fact${wrong.length > 1 ? "s" : ""}</a>` : ""}
          ${best ? `<a class="act" href="#fixes">${icon("spark", "ic xs")} Test a change</a>` : ""}
        </div>
      </section>

      <div id="plan-slot"></div>

      ${d.source === "sample" ? "" : `<header class="block-h stand-h"><div><h2>Where you stand</h2><p>What Google AI Mode and ChatGPT say today, before any change.</p></div></header>`}
      <section class="tiles" data-stagger=".tile">
        ${tile("answers", "Recommended", `<span class="num">${v.mention.count}</span>`, `of ${v.mention.of} AI answers`, "me")}
        ${tile("rank", "Most recommended nearby", top ? esc(top.name) : "–", top ? `in ${top.count} of ${top.of} answers` : "")}
        ${tile("rank", "Your place nearby", myPos ? `<span class="num">#${myPos}</span>` : "–", `of ${d.ladder.length} places named`)}
        ${v.engines.length === 1 ? tile("answers", "Questions asked", `<span class="num">${v.prompts}</span>`, `${v.runs_per_prompt > 1 ? `each ${v.runs_per_prompt} times, ` : ""}on ${ENGINE[v.engines[0]!]}`) : tile("answers", "By AI engine", v.engines.map((e) => `<span class="num">${v.by_engine[e]?.count ?? 0}</span>`).join('<span class="t-sep">/</span>'), v.engines.map((e) => `${ENGINE[e]} ${v.by_engine[e]?.count ?? 0} of ${v.by_engine[e]?.of ?? 0}`).join(" · "))}
        ${tile("answers", "Linked your website", `<span class="num">${v.citation.count}</span>`, `of ${v.citation.of} answers`)}
        ${!d.accuracy ? tile("facts", "Facts AI gets right", "Not checked", "Confirm your details to check them") : ""}
        ${d.accuracy ? tile("facts", "Facts AI gets right", `<span class="num">${d.accuracy.correct}</span>`, `of ${d.accuracy.measured}${wrong.length ? ` · ${wrong.length} to fix` : ""}`, wrong.length ? "warn" : "") : ""}
      </section>

      ${best ? `<a class="next" href="#fixes" data-goto-fix="${esc(best.id)}">
        <span class="next-k">Next step</span>
        <span class="next-t">${esc(best.title)}</span>
        <span class="next-s">${sim ? `Predicted <b class="num">${sim.before.count} → ${sim.after.count}</b> of ${sim.after.of}` : best.lift_points !== undefined ? `Predicted <b class="num">${signed(best.lift_points)} pts</b>` : esc(best.where)}</span>
        ${icon("arrow", "ic xs")}
      </a>` : ""}

      <section class="block" id="answers">
        <header class="block-h">
          <div><h2>What AI says</h2><p>One answer for each question${v.runs_per_prompt > 1 ? ` (we asked each ${v.runs_per_prompt} times)` : ""}, word for word. Click one to read it in full.</p></div>
          <div class="seg" role="tablist">
            <button class="on" data-f="all">All</button>
            <button data-f="you">Named you</button>
            <button data-f="not">Didn't</button>
          </div>
        </header>
        <div class="table" role="table">
          <div class="tr th" role="row"><span>Question</span><span>Engine</span><span>You</span><span>Also recommended</span></div>
          <div id="rows"></div>
        </div>
        <p class="t-foot" id="rows-foot"></p>
      </section>

      <section class="block two" id="rank">
        <div>
          <header class="block-h"><div><h2>Who gets picked</h2><p>How often each place is named across all answers.</p></div></header>
          <div class="list" data-bars>${ladderRows(d)}</div>
        </div>
        <div>
          <header class="block-h"><div><h2>By what guests ask</h2><p>Where you show up, and where you don't.</p></div></header>
          <div class="list">${d.by_intent
            .map(
              (i) => `<div class="li intent ${i.count === 0 ? "zero" : ""}"><span>${esc(cap(i.label))}</span><span class="dots">${Array.from({ length: i.of }, (_, k) => `<i class="${k < i.count ? "on" : ""}"></i>`).join("")}</span><span class="num">${i.count} of ${i.of}</span></div>`,
            )
            .join("")}</div>
        </div>
      </section>

      ${d.insights.length ? `<section class="block">
        <header class="block-h"><div><h2>Why others get picked</h2><p>What we found in the answers and the pages AI read to write them.</p></div></header>
        <div class="list">${d.insights.map(reasonRow).join("")}</div>
      </section>` : ""}

      ${d.facts || d.accuracy ? factsSection(d) : ""}
      ${fixes.length ? fixSection(d) : ""}

      <footer class="foot">
        <span>${d.source === "sample" ? "Sample data: a made-up restaurant, run through the real scoring." : `Checked ${new Date(d.generated_at).toLocaleString()}.`}</span>
        <button class="link" id="how">How we count</button>
      </footer>
      <p class="how-box" id="how-box" hidden>We asked ${v.engines.map((e) => ENGINE[e]).join(" and ")} ${v.prompts} questions guests ask${v.runs_per_prompt > 1 ? `, ${v.runs_per_prompt} times each` : ""}, and counted the answers that name you.${v.rows.error ? ` ${v.rows.error} answers failed and aren't counted.` : ""} Facts are scored separately. Numbers marked predicted come from our simulator, which reads the same pages AI cites.</p>
    </main>
  </div>
  <div class="sheet" id="sheet" hidden><div class="sheet-card" role="dialog" aria-modal="true"><button class="sheet-x" id="sheet-x" aria-label="Close">×</button><div id="sheet-body"></div></div></div>`;

  wireAnswers(d);
  wireFixes(d);
  void mountPlan(d, icon);
  wireFacts();
  wireRail();
  growBars(".br-bar i");
  reveal(".hello, .tiles, .next, .block");
  tactile(".act, .tile, .seg button, .fix-opt, .sm-btn, .rail a, .rail-new, .next");

  document.getElementById("how")!.addEventListener("click", () => {
    const b = document.getElementById("how-box")!;
    b.hidden = !b.hidden;
  });
  document.getElementById("again")!.addEventListener("click", () => {
    history.replaceState(null, "", location.pathname);
    renderStart();
  });
  document.querySelectorAll<HTMLElement>("[data-goto-fix]").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelector<HTMLButtonElement>(`.fix-opt[data-fix="${b.dataset.gotoFix}"]`)?.click();
    }),
  );
  window.scrollTo({ top: 0 });
}

/** Highlights the rail icon for the section in view. */
function wireRail() {
  const links = new Map([...document.querySelectorAll<HTMLElement>("[data-rail]")].map((a) => [a.dataset.rail!, a]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach((a) => a.classList.remove("on"));
        links.get(e.target.id)?.classList.add("on");
      }
    },
    { rootMargin: "-40% 0px -55% 0px" },
  );
  links.forEach((_, id) => {
    const el = document.getElementById(id);
    if (el) io.observe(el);
  });
  links.get("top")?.classList.add("on");
}

function ladderRows(d: DashboardData): string {
  const max = Math.max(1, ...d.ladder.map((l) => l.count));
  const shown = d.ladder.slice(0, 7);
  const meRow = d.ladder.find((l) => l.is_target);
  const rows = shown.map((l, i) => ({ l, pos: i + 1 }));
  if (meRow && !shown.includes(meRow)) rows.push({ l: meRow, pos: d.ladder.indexOf(meRow) + 1 });
  return rows
    .map(
      ({ l, pos }) => `<div class="li bench ${l.is_target ? "me" : ""}">
      <span class="br-pos num">${pos}</span>
      <span class="br-name">${esc(l.name)}${l.is_target ? ' <span class="you-tag">You</span>' : ""}</span>
      <span class="br-bar"><i style="width:${Math.max(1.5, (l.count / max) * 100)}%"></i></span>
      <span class="num">${l.count}</span>
    </div>`,
    )
    .join("");
}

function reasonRow(i: Insight): string {
  const ev = i.evidence?.[0];
  return `<div class="li reason">
    <span class="r-ic">${icon(INSIGHT_ICON[i.kind], "ic sm")}</span>
    <div>
      <p class="r-t">${esc(i.title)}</p>
      <p class="r-w">${esc(i.why)}</p>
      ${ev ? `<p class="r-ev">${ev.quote ? `“${esc(ev.quote.length > 120 ? `${ev.quote.slice(0, 117)}…` : ev.quote)}” · ` : ""}<a href="${esc(ev.url)}" target="_blank" rel="noopener">${esc(ev.title ?? host(ev.url))}</a></p>` : ""}
    </div>
  </div>`;
}

// What AI says: a table of answers, filterable and searchable; a row opens the
// full answer in the sheet.
function wireAnswers(d: DashboardData) {
  const me = d.business.name;
  const others = d.ladder.filter((l) => !l.is_target).map((l) => l.name);
  const box = document.getElementById("rows")!;
  const foot = document.getElementById("rows-foot")!;
  const find = document.getElementById("find") as HTMLInputElement;
  let filter: "all" | "you" | "not" = "all";
  let all = false;

  const row = (a: AnswerView) => {
    const i = d.answers.indexOf(a);
    const also = a.named.filter((n) => n !== me);
    return `<button class="tr" role="row" data-ans="${i}">
      <span class="q">${esc(a.prompt)}</span>
      <span class="eng"><span class="eng-dot ${a.engine}"></span>${ENGINE[a.engine]}</span>
      <span>${a.named_target ? `<span class="pill yes">Named</span>` : `<span class="pill no">Not named</span>`}</span>
      <span class="also">${also.length ? `${esc(also.slice(0, 2).join(", "))}${also.length > 2 ? ` <span class="muted">+${also.length - 2}</span>` : ""}` : `<span class="muted">–</span>`}</span>
    </button>`;
  };
  const draw = () => {
    const q = find.value.trim().toLowerCase();
    const list = d.answers.filter(
      (a) =>
        (filter === "all" ? true : filter === "you" ? a.named_target : !a.named_target) &&
        (!q || `${a.prompt} ${a.named.join(" ")} ${a.citations.map((c) => c.url).join(" ")}`.toLowerCase().includes(q)),
    );
    const shown = all || q ? list : list.slice(0, 8);
    box.innerHTML = shown.map(row).join("") || `<p class="empty">No answers match.</p>`;
    foot.innerHTML =
      list.length > shown.length
        ? `Showing ${shown.length} of ${list.length} · <button class="link" id="more-rows">Show all</button>`
        : `${list.length} answer${list.length === 1 ? "" : "s"}`;
    document.getElementById("more-rows")?.addEventListener("click", () => {
      all = true;
      draw();
    });
    box.querySelectorAll<HTMLButtonElement>("[data-ans]").forEach((b) =>
      b.addEventListener("click", () => openAnswer(d.answers[Number(b.dataset.ans)]!, me, others)),
    );
  };
  document.querySelectorAll<HTMLButtonElement>(".seg button").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".seg .on").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      filter = b.dataset.f as typeof filter;
      all = false;
      draw();
    }),
  );
  find.addEventListener("input", () => {
    draw();
    if (find.value.trim()) document.getElementById("answers")!.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      find.focus();
    }
  });
  draw();
}

function openAnswer(a: AnswerView, me: string, others: string[]) {
  document.getElementById("sheet-body")!.innerHTML = `
    <p class="s-k"><span class="eng-dot ${a.engine}"></span>${ENGINE[a.engine]} · ${a.named_target ? `<span class="pill yes">Named you</span>` : `<span class="pill no">Didn't name you</span>`}</p>
    <h3 class="sheet-h">${esc(a.prompt)}</h3>
    ${a.places?.length ? `<p class="s-k">Places Google showed with this answer</p><div class="places">${a.places.map((n) => `<span class="place ${n === me ? "me" : ""}">${esc(n)}</span>`).join("")}</div>` : ""}
    <div class="md">${renderMarkdown(a.text, { you: [me], others })}</div>
    ${a.citations.length ? `<p class="s-k">Sources it used</p><div class="src-list">${a.citations
      .slice(0, 10)
      .map((c) => `<a class="src" href="${esc(c.url)}" target="_blank" rel="noopener" title="${esc(c.snippet ?? c.title ?? "")}"><span class="fav">${esc(host(c.url).charAt(0).toUpperCase())}</span><span>${esc(c.title ?? host(c.url))}<small>${esc(host(c.url))}</small></span></a>`)
      .join("")}</div>` : ""}`;
  openSheet();
}

function openSheet() {
  const sheet = document.getElementById("sheet")!;
  sheet.hidden = false;
  sheetIn(sheet);
  document.body.classList.add("locked");
  const close = () => {
    sheet.hidden = true;
    document.body.classList.remove("locked");
  };
  document.getElementById("sheet-x")!.onclick = close;
  sheet.onclick = (e) => {
    if (e.target === sheet) close();
  };
  document.onkeydown = (e) => {
    if (e.key === "Escape") close();
  };
}

function factsSection(d: DashboardData): string {
  const a = d.accuracy;
  const wrong = a?.items.filter((i) => i.label !== "correct") ?? [];
  return `<section id="facts" class="block">
    <header class="block-h"><div><h2>Your facts</h2><p>${a ? `AI gets ${a.correct} of ${a.measured} right. ` : ""}Confirm what's true and we'll check AI against it. Scored separately from being recommended.</p></div></header>
    ${wrong.length ? `<div class="table facts-t">
      <div class="tr th"><span>Issue</span><span>AI says</span><span>Actually</span><span>Seen on</span></div>
      ${wrong
        .map(
          (w) => `<div class="tr static"><span><span class="pill ${w.label === "missing_or_hedged" ? "no" : "bad"}">${esc(w.label_text)}</span></span><span>${w.said ? esc(w.said) : `<span class="muted">Not sure</span>`}</span><span><b>${esc(w.truth)}</b></span><span class="muted">${w.evidence ? `<a href="${esc(w.evidence.url)}" target="_blank" rel="noopener" title="${esc(w.evidence.paragraph)}">${esc(host(w.evidence.url))}</a>` : "–"}</span></div>`,
        )
        .join("")}
    </div>` : ""}
    ${d.facts ? `<div class="list facts-list">${d.facts
      .map(
        (f) => `<div class="li fact ${f.disagree ? "warn" : ""}">
        <span class="f-k">${esc(f.label)}</span>
        <span class="f-v">${esc(f.value)}${f.disagree ? `<small>Sources disagree: ${f.sources.map((s) => `${esc(s.source)} ${esc(s.value)}`).join(" · ")}</small>` : ""}</span>
        <span class="f-act">${f.disagree ? `<button class="sm-btn dark" data-confirm>Confirm</button>` : `<button class="sm-btn" data-confirm>Looks right</button>`}</span>
      </div>`,
      )
      .join("")}</div>` : ""}
  </section>`;
}

// Fixes and "test a change" in one place: pick a fix on the left, see its
// predicted effect and the text to paste on the right.
function fixSection(d: DashboardData): string {
  const list = d.fixes ?? [];
  const base = d.visibility.mention;
  return `<section id="fixes" class="block">
    <header class="block-h"><div><h2>Fixes</h2><p>${list.some((f) => f.lift_points !== undefined) ? "Pick one to see what it would change. Each was tested in our simulator on questions it wasn't tuned on, so the numbers are predictions." : "Ready to paste, written only from your confirmed facts. Not tested in the simulator yet, so there are no predictions."}</p></div></header>
    <div class="fix-wrap">
      <div class="fix-list" role="radiogroup">
        ${list
          .map(
            (f, i) => `<button class="fix-opt ${i === 0 ? "on" : ""}" data-fix="${esc(f.id)}" role="radio" aria-checked="${i === 0}">
          <span class="fo-ic">${icon(fixIcon(f), "ic sm")}</span>
          <span class="fo-t">${esc(f.title)}<small>${esc(f.where)}</small></span>
          <span class="fo-l ${f.real ? "real" : ""}">${f.lift_points !== undefined ? `${signed(f.lift_points)} pts` : f.what_if ? "What-if" : ""}</span>
        </button>`,
          )
          .join("")}
        <div class="own">
          <label for="own">Or test your own change</label>
          <textarea id="own" rows="2" placeholder="e.g. Add to the website: “Kitchen open until midnight on Fridays and Saturdays.”"></textarea>
          <button class="sm-btn dark" id="own-go">Test it</button>
          <p class="fine" id="own-msg"></p>
        </div>
      </div>
      <div class="fix-detail" id="fix-detail" data-base="${base.count}" data-of="${base.of}"></div>
    </div>
  </section>`;
}

function wireFixes(d: DashboardData) {
  const box = document.getElementById("fix-detail");
  if (!box) return;
  const base = d.visibility.mention;
  let shownAfter = base.count;
  const show = (f: FixView) => {
    const s = d.simulation?.fix_id === f.id ? d.simulation : undefined;
    const after = s
      ? s.after.count
      : f.lift_points !== undefined
        ? Math.max(0, Math.min(base.of, Math.round(base.count + (f.lift_points / 100) * base.of)))
        : undefined;
    const before = s ? s.before : base;
    const of = s ? s.after.of : base.of;
    box.innerHTML = `
      <p class="fd-why">${esc(f.why)}</p>
      ${after !== undefined ? `<div class="fd-ba">
        <div><span>Today</span><b class="num">${before.count}</b><small>of ${of}</small></div>
        <span class="fd-arrow">${icon("arrow", "ic sm")}</span>
        <div class="after"><span>With this change</span><b class="num" id="fd-after">${shownAfter}</b><small>of ${of} · predicted</small></div>
      </div>
      ${f.range ? `<p class="fine">Likely range ${signed(f.range[0])} to ${signed(f.range[1])} points${f.real ? "" : ", so it might not help"}.</p>` : ""}` : `<p class="fine">${f.what_if ? "A what-if: something to ask for, not something you can change directly." : ""}</p>`}
      <p class="fd-k">Where</p><p class="fd-v">${esc(f.where)}</p>
      <p class="fd-k">Text to paste</p>
      <div class="paste"><p>${esc(f.text)}</p><button class="sm-btn" id="copy-fix">${icon("copy", "ic xs")} Copy</button></div>
      ${after === undefined && !f.what_if ? `<button class="sm-btn dark" id="test-fix" style="margin-top:12px">Test this in the simulator</button>` : ""}`;
    const a = document.getElementById("fd-after");
    if (a && after !== undefined) {
      countTo(a, shownAfter, after);
      shownAfter = after;
    }
    document.getElementById("test-fix")?.addEventListener("click", () => {
      const own = document.getElementById("own") as HTMLTextAreaElement;
      own.value = f.text;
      (document.getElementById("own-go") as HTMLButtonElement).click();
    });
    document.getElementById("copy-fix")!.addEventListener("click", async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      await navigator.clipboard.writeText(f.text).catch(() => undefined);
      b.textContent = "Copied";
    });
  };
  document.querySelectorAll<HTMLButtonElement>(".fix-opt").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".fix-opt").forEach((x) => {
        x.classList.remove("on");
        x.setAttribute("aria-checked", "false");
      });
      b.classList.add("on");
      b.setAttribute("aria-checked", "true");
      const f = d.fixes?.find((x) => x.id === b.dataset.fix);
      if (f) show(f);
    }),
  );
  if (d.fixes?.[0]) show(d.fixes[0]);
  const report = new URLSearchParams(location.search).get("report") ?? d.business.id;
  const go = document.getElementById("own-go") as HTMLButtonElement;
  const own = document.getElementById("own") as HTMLTextAreaElement;
  go.addEventListener("click", async () => {
    const text = own.value.trim();
    const msg = document.getElementById("own-msg")!;
    if (!text) {
      msg.textContent = "Write the change you'd make first.";
      return;
    }
    go.disabled = true;
    msg.textContent = "Testing in the simulator. A new change takes about a minute…";
    const r = await simulateChange(report, text);
    go.disabled = false;
    if (!r.ok) {
      msg.textContent = r.message;
      return;
    }
    msg.textContent = "";
    const x = r.result;
    document.querySelectorAll(".fix-opt").forEach((o) => {
      o.classList.remove("on");
      o.setAttribute("aria-checked", "false");
    });
    const prediction = x.lift_points === null
      ? "There are too few scorable simulated answers to compare mention rates."
      : `The predicted mention rate changes by <b>${x.lift_points === 0 ? "0" : signed(x.lift_points)} percentage point${Math.abs(x.lift_points) === 1 ? "" : "s"}</b>.`;
    box.innerHTML = `
      <p class="fd-k">Your change</p>
      <div class="paste"><p>${esc(text)}</p></div>
      <div class="fd-ba" style="margin-top:16px">
        <div><span>Homepage today</span><b class="num">${x.before.count}</b><small>of ${x.before.of} simulated answers</small></div>
        <span class="fd-arrow">${icon("arrow", "ic sm")}</span>
        <div class="after"><span>With your change</span><b class="num" id="own-after">${x.before.count}</b><small>of ${x.after.of} · predicted</small></div>
      </div>
      <p class="fd-why" style="margin-top:14px">${prediction}</p>
      <p class="fine">${esc(x.note)}${x.failed ? ` ${x.failed} simulated answers failed and aren't counted.` : ""} These are simulated answers, so they won't match the real check above.</p>`;
    countTo(document.getElementById("own-after")!, x.before.count, x.after.count);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
}

function wireFacts() {
  document.querySelectorAll<HTMLButtonElement>("[data-confirm]").forEach((b) =>
    b.addEventListener("click", () => {
      const row = b.closest(".fact")!;
      row.classList.add("confirmed");
      row.querySelector(".f-act")!.innerHTML = `<span class="f-ok">${icon("check", "ic xs")} Confirmed</span>`;
    }),
  );
}
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.get("report")) {
  getReport(params.get("report")!).then(renderDashboard, (e) => renderStart(e instanceof Error ? e.message : String(e)));
} else if (params.has("sample")) {
  getSample().then(renderDashboard, (e) => renderStart(String(e)));
} else {
  renderStart();
  intro();
}

/**
 * The Surfaced logo reveal (web/public/media/surfaced.mp4), once per session,
 * over the start page. Any click or key skips it. With reduced motion on, the
 * finished wordmark (the video's last frame) shows for a moment and fades.
 */
function intro() {
  if (sessionStorage.getItem("surfaced:intro")) return;
  sessionStorage.setItem("surfaced:intro", "1");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = document.createElement("div");
  el.className = "intro";
  el.innerHTML = still
    ? `<img src="/media/surfaced.jpg" alt="Surfaced">`
    : `<video src="/media/surfaced.mp4" poster="/media/surfaced.jpg" autoplay muted playsinline aria-label="Surfaced"></video><button type="button" class="intro-skip">Skip</button>`;
  document.body.append(el);
  const done = () => {
    if (el.classList.contains("out")) return;
    el.classList.add("out");
    el.addEventListener("transitionend", () => el.remove(), { once: true });
    window.setTimeout(() => el.remove(), 900);
    removeEventListener("keydown", done);
  };
  el.addEventListener("click", done);
  addEventListener("keydown", done);
  if (still) {
    window.setTimeout(done, 1200);
    return;
  }
  const video = el.querySelector("video")!;
  video.addEventListener("ended", () => window.setTimeout(done, 350), { once: true });
  video.addEventListener("error", done, { once: true });
  // Autoplay can be refused (power saving): don't leave the page covered.
  video.play().catch(() => window.setTimeout(done, 1200));
}

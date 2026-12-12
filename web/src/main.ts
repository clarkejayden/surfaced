/**
 * Seora owner dashboard.
 *
 * Visual references (from the "Seora UI references" board), followed closely:
 *  - Start: the Standout hero. Warm off-white, a two-tone serif headline, one
 *    dark-green pill button, three small product cards on a green band.
 *  - Checking: one plain sentence and one progress bar. No feeds or counters.
 *  - Results: the Airbnb host app. White, plain sans, hairline dividers, a big
 *    centred score with a row of category columns, review-style answer
 *    quotes, "Your next steps" cards, and the weekend-price screen for testing
 *    a change.
 *  - Inside it: Bland's ranked bars (your row in colour) and Wispr's two
 *    panels for before and after, sized by the numbers.
 * References only: no app's branding is copied.
 */
import "./fonts.css";
import "./styles.css";
import type { AnswerView, Count, DashboardData, FixView, Insight } from "../../src/pipeline/dashboard.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getSample, simulateChange, startRun } from "./api.js";
import { esc, renderMarkdown } from "./md.js";
import { chatLoop, magnetic, countTo, growBars, lift, progressTo, reveal, sheetIn, slidingTabs, tactile, ticker, wordsIn } from "./motion.js";

const app = document.getElementById("app")!;
const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };
const ENGINE_SHORT: Record<string, string> = { google_ai_mode: "G", chatgpt: "C" };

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

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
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

const brand = () => `<div class="brand"><span class="mark"><i></i></span>Seora</div>`;

// ---------------------------------------------------------------------------
// Start (Standout hero)

function renderStart(error?: string) {
  document.body.className = "warm";
  app.innerHTML = `
  <header class="hero-nav">
    ${brand()}
    <button class="pill-btn ghost" id="sample-top">See a sample report</button>
  </header>
  <main class="hero">
    <span class="badge"><span class="badge-dot"></span>For restaurants and bars · Meatpacking District</span>
    <h1 class="display">See what AI tells<br/><span class="soft">your next guest.</span></h1>
    <p class="hero-sub">Seora asks Google AI Mode and ChatGPT the questions your guests ask, shows who gets recommended and why, and tests fixes before you publish anything.</p>
    <form id="start-form" class="hero-form" autocomplete="off">
      <label class="hf-field"><span>Restaurant or bar</span><input id="biz" name="business" placeholder="e.g. Pastis" required /></label>
      <label class="hf-field"><span>Website <em>optional</em></span><input id="site" name="website" placeholder="yourplace.com" /></label>
      <button class="pill-btn" type="submit">Check my business ${icon("arrow", "ic sm")}</button>
    </form>
    ${error ? `<p class="hero-error">${icon("alert", "ic sm")} ${esc(error)}</p>` : ""}
    <ul class="hero-meta">
      <li>${icon("clock", "ic xs")} About two minutes</li>
      <li>${icon("spark", "ic xs")} Free</li>
      <li>${icon("shield", "ic xs")} Nothing is published</li>
    </ul>
  </main>
  <section class="band">
    <div class="band-cards" data-stagger=".pcard">
      <article class="pcard">
        <p class="day">Step one</p>
        <h3 class="pcard-title">We ask what your guests ask.</h3>
        <div class="mini chat">
          <div class="bubble q">Best date-night spot near the Meatpacking District?</div>
          <div class="bubble a"><b>Lantern Room</b> for candlelight, or <b>Cobble &amp; Vine</b> for natural wine…</div>
          <div class="mini-foot"><span class="dot-live"></span>Google AI Mode · ChatGPT</div>
        </div>
      </article>
      <article class="pcard">
        <p class="day">Step two</p>
        <h3 class="pcard-title">You see who gets picked, and why.</h3>
        <div class="mini bars" data-bars>
          ${(
            [
              ["Lantern Room", 60, false],
              ["Pier Nine", 40, false],
              ["Your place", 20, true],
              ["Saint Ash", 15, false],
            ] as const
          )
            .map(([n, w, me]) => `<div class="mb ${me ? "me" : ""}"><span>${n}</span><i><b style="width:${w}%"></b></i></div>`)
            .join("")}
          <p class="mini-note">Cited: “Best late-night eats” on two food guides</p>
        </div>
      </article>
      <article class="pcard">
        <p class="day">Step three</p>
        <h3 class="pcard-title">You test a fix before it goes live.</h3>
        <div class="mini fixcard">
          <div class="fx-top"><span>Add your late hours</span><span class="fx-lift">+15 pts</span></div>
          <div class="fx-row"><div><small>Today</small><b>2 of 8</b></div>${icon("arrow", "ic sm")}<div><small>Predicted</small><b class="g">3 of 8</b></div></div>
          <p class="mini-note">${icon("check", "ic xs")} Tested on questions it wasn't tuned on</p>
        </div>
      </article>
    </div>
  </section>`;
  document.getElementById("start-form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const business = (document.getElementById("biz") as HTMLInputElement).value.trim();
    let website = (document.getElementById("site") as HTMLInputElement).value.trim();
    if (website && !/^https?:\/\//.test(website)) website = `https://${website}`;
    if (business) void runLive(business, website || undefined);
  });
  document.getElementById("sample-top")!.addEventListener("click", () => void runLive("Harbor Test Kitchen", undefined, true));
  wordsIn(document.querySelector(".hero .display"));
  reveal(".badge, .hero-sub, .hero-form, .hero-meta");
  reveal(".band-cards[data-stagger]");
  growBars(".mini.bars .mb b");
  chatLoop(document.querySelector<HTMLElement>(".mini.chat"));
  lift(".pcard");
  magnetic(".hero-form .pill-btn, #sample-top");
  tactile(".pill-btn, .round-btn, .dark-btn, .sm-btn, .step-card, .t-opt, .outline-btn");
}

// ---------------------------------------------------------------------------
// Checking: one sentence, one bar, one short status line.

async function runLive(business: string, website?: string, sample = false) {
  document.body.className = "warm";
  app.innerHTML = `
  <header class="hero-nav">${brand()}</header>
  <main class="checking">
    <h1 class="display sm">Checking ${esc(business)}</h1>
    <p class="hero-sub">We're asking Google AI Mode and ChatGPT what guests near you ask. This takes about two minutes.</p>
    <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i id="pbar"></i></div>
    <p class="pstatus" id="pstatus">Starting…</p>
  </main>`;
  const bar = document.getElementById("pbar")!;
  const status = document.getElementById("pstatus")!;
  let answers = 0;
  let expected = 20;
  const setPct = (p: number) => {
    progressTo(bar, p);
    bar.parentElement!.setAttribute("aria-valuenow", String(Math.round(p)));
  };
  setPct(4);
  wordsIn(document.querySelector(".checking .display"));
  const onEvent = (e: ProgressEvent) => {
    const d = (e.data ?? {}) as { named_target?: boolean; total?: number };
    if (typeof d.total === "number" && d.total > 0) expected = d.total;
    if (e.step === "audit" && d.named_target !== undefined) {
      answers++;
      setPct(10 + (answers / expected) * 85);
      status.textContent = `Read ${answers} of about ${expected} AI answers`;
    } else if (e.step === "done") {
      setPct(100);
      status.textContent = "Done";
    } else if (e.step === "error") {
      status.textContent = e.message;
    } else if (answers === 0) {
      status.textContent = e.step === "scrape" ? "Looking up your business" : "Asking AI";
    }
  };
  try {
    const { run_id } = await startRun(business, { website, sample });
    const data = await followRun(run_id, onEvent);
    await new Promise((r) => setTimeout(r, 400));
    renderDashboard(data);
  } catch (err) {
    renderStart(err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Results (Airbnb host)

function renderDashboard(d: DashboardData) {
  document.body.className = "";
  const v = d.visibility;
  const ver = verdict(v.mention.rate);
  const me = d.business.name;
  const top = d.ladder.find((l) => !l.is_target);
  const wrongFacts = d.accuracy?.items.filter((i) => i.label !== "correct") ?? [];
  const disputed = d.facts?.filter((f) => f.disagree) ?? [];
  const toConfirm = wrongFacts.length || disputed.length;

  const tabs: Array<[string, string]> = [
    ["today", "Today"],
    ["ranking", "Ranking"],
    ["answers", "What AI says"],
    ...(d.facts || d.accuracy ? ([["facts", "Your facts"]] as Array<[string, string]>) : []),
    ...(d.fixes ? ([["steps", "Next steps"]] as Array<[string, string]>) : []),
    ["test", "Test a change"],
  ];

  app.innerHTML = `
  <header class="topbar">
    <div class="tb-in">
      ${brand()}
      <nav class="tabs">${tabs.map(([id, label], i) => `<a href="#${id}" class="${i === 0 ? "on" : ""}" data-tab="${id}">${label}</a>`).join("")}</nav>
      <div class="tb-right">
        ${d.source === "sample" ? `<span class="tag-sample">Sample data</span>` : ""}
        <button class="round-btn" id="again">New check</button>
        <span class="avatar" title="${esc(me)}">${esc(initials(me))}</span>
      </div>
    </div>
  </header>

  <main>
    <section id="today" class="wrap welcome">
      <div>
        <h1 class="h-welcome">${greeting()}${d.source === "sample" ? "" : `, ${esc(me)}`}.</h1>
        <p class="sub">AI recommended ${esc(me)} in ${v.mention.count} of ${v.mention.of} searches near ${esc(d.area)}${top ? `. ${esc(top.name)} came up in ${top.count}` : ""}.</p>
        ${d.source === "sample" ? `<p class="sample-note">${icon("alert", "ic xs")} A made-up restaurant with made-up answers, run through the real scoring, to show how Seora works.</p>` : ""}
      </div>
      ${toConfirm ? `<a class="alert-card" href="#facts">
        <div><b>Confirm ${toConfirm} detail${toConfirm > 1 ? "s" : ""}</b><span>AI gets ${wrongFacts.length ? `${wrongFacts.length} fact${wrongFacts.length > 1 ? "s" : ""} wrong` : "some facts unsure"} about you</span><u>Start</u></div>
        ${icon("alert", "ic lg")}
      </a>` : ""}
    </section>

    <section class="wrap score">
      <div class="score-num">${pct(v.mention)}</div>
      <h2 class="score-word">${ver.word}</h2>
      <p class="score-line">${ver.line} Named in ${v.mention.count} of ${v.mention.of} AI answers to ${v.prompts} guest questions${v.runs_per_prompt > 1 ? `, asked ${v.runs_per_prompt} times each` : ""}.</p>
      <button class="text-link" id="how">How we score</button>
      <div class="how-box" id="how-box" hidden>
        We ask each question to ${v.engines.map((e) => ENGINE[e]).join(" and ")} and count the answers that name you. Answers that failed${v.rows.error ? ` (${v.rows.error} this time)` : ""} aren't counted. How accurate AI is about you is scored separately, so a wrong fact never hides inside this number.
      </div>

      <div class="cats" data-stagger=".cat">
        <div class="cat overall">
          <span class="cat-k">By engine</span>
          ${v.engines
            .map((e) => {
              const c = v.by_engine[e];
              return c ? `<div class="eng-row"><span>${ENGINE_SHORT[e]}</span><i><b style="width:${Math.max(2, (c.rate ?? 0) * 100)}%"></b></i></div>` : "";
            })
            .join("")}
        </div>
        ${v.engines
          .map((e) => {
            const c = v.by_engine[e];
            return c ? cat(ENGINE[e]!, pct(c), `${c.count} of ${c.of}`, "chat") : "";
          })
          .join("")}
        ${cat("Linked your site", pct(v.citation), `${v.citation.count} of ${v.citation.of}`, "link")}
        ${cat("Position when named", v.average_rank ? `#${v.average_rank.toFixed(1)}` : "–", "average", "rank")}
        ${cat("Share of names", pct(v.share_of_voice), "of all places", "pie")}
        ${d.accuracy ? cat("Facts right", `${d.accuracy.correct}/${d.accuracy.measured}`, "checked", "check") : ""}
      </div>

      <div class="chips-row" data-stagger=".chip-int">
        ${d.by_intent
          .map((i) => `<span class="chip-int ${i.count === 0 ? "zero" : ""}">${esc(cap(i.label))} <em>${i.count} of ${i.of}</em></span>`)
          .join("")}
      </div>
    </section>

    ${d.simulation ? beforeAfter(d) : ""}

    <section id="ranking" class="wrap split">
      <div class="split-l">
        <p class="kicker">Ranking</p>
        <h2 class="h2">${top ? `${esc(top.name)} is named ${ratio(top.count, v.mention.count)} you.` : "Where you rank nearby."}</h2>
        <p class="sub">How often AI names each place nearby, out of ${v.mention.of} answers. Your row is in green.</p>
      </div>
      <div class="bench" data-bars>
        <div class="bench-head"><span>Places AI names near ${esc(d.area)}</span><span>Answers</span></div>
        ${ladderRows(d)}
      </div>
    </section>

    <section class="wrap">
      <p class="kicker">Why others get picked</p>
      <h2 class="h2">What's holding you back</h2>
      <div class="why-grid" data-stagger=".why">${d.insights.map(insightCard).join("") || `<p class="sub">Nothing stands out: AI recommends you as often as anyone nearby.</p>`}</div>
    </section>

    <section id="answers" class="wrap">
      <div class="sec-head">
        <div><p class="kicker">What AI says</p><h2 class="h2">Real answers, word for word</h2></div>
        <div class="seg" role="tablist">
          <button class="on" data-f="all">All ${d.answers.length}</button>
          <button data-f="you">Named you ${d.answers.filter((a) => a.named_target).length}</button>
          <button data-f="not">Didn't ${d.answers.filter((a) => !a.named_target).length}</button>
        </div>
      </div>
      <div class="reviews" id="reviews"></div>
      <button class="outline-btn" id="more-answers" hidden>Show all answers</button>
    </section>

    ${d.facts || d.accuracy ? factsSection(d) : ""}
    ${d.fixes ? stepsSection(d.fixes) : ""}
    ${testSection(d)}

    <footer class="wrap foot">
      <span>${d.source === "sample" ? "Sample data, made up for illustration." : `Checked ${new Date(d.generated_at).toLocaleString()}.`} Predicted numbers come from our simulator, which reads the same pages AI cites. Real results follow once Google and ChatGPT re-read your pages.</span>
    </footer>
  </main>
  <div class="sheet" id="sheet" hidden><div class="sheet-card" role="dialog" aria-modal="true"><button class="sheet-x" id="sheet-x" aria-label="Close">×</button><div id="sheet-body"></div></div></div>`;

  wireAnswers(d);
  wireSteps(d);
  wireTest(d);
  wireFacts();
  wireTabs();
  slidingTabs(document.querySelector<HTMLElement>(".tabs"));
  wordsIn(document.querySelector(".h-welcome"));
  wordsIn(document.querySelector(".score-word"), 0.3);
  ticker(".score-num, .cat-v, .ba-p b, .br-val");
  growBars(".br-bar i, .eng-row b");
  reveal(".score .cats[data-stagger], .chips-row[data-stagger], .ba-in, .split-l, .bench, .why-grid[data-stagger], .reviews, .info-card, .wrongs[data-stagger], .step-cards[data-stagger], .test-num, .test-opts[data-stagger]");
  lift(".why, .step-card");
  magnetic(".ba .pill-btn, #again");
  tactile(".pill-btn, .round-btn, .dark-btn, .sm-btn, .step-card, .t-opt, .outline-btn, .seg button");
  document.getElementById("how")!.addEventListener("click", () => {
    const b = document.getElementById("how-box")!;
    b.hidden = !b.hidden;
  });
  document.getElementById("again")!.addEventListener("click", () => {
    history.replaceState(null, "", location.pathname);
    renderStart();
  });
  window.scrollTo({ top: 0 });
}

function cat(label: string, value: string, sub: string, ic: string): string {
  return `<div class="cat"><span class="cat-k">${esc(label)}</span><span class="cat-v">${esc(value)}</span><span class="cat-s">${esc(sub)}</span>${icon(ic, "ic cat-ic")}</div>`;
}

function ratio(a: number, b: number): string {
  if (b === 0) return "often, while AI never names";
  const r = a / b;
  if (r >= 1.9) return `${Number.isInteger(Math.round(r * 10) / 10) ? Math.round(r) : (Math.round(r * 10) / 10).toFixed(1)}× as often as`;
  if (r > 1.05) return "more often than";
  return "about as often as";
}

function ladderRows(d: DashboardData): string {
  const max = Math.max(1, ...d.ladder.map((l) => l.count));
  const shown = d.ladder.slice(0, 8);
  const meRow = d.ladder.find((l) => l.is_target);
  const rows = shown.map((l, i) => ({ l, pos: i + 1 }));
  if (meRow && !shown.includes(meRow)) rows.push({ l: meRow, pos: d.ladder.indexOf(meRow) + 1 });
  return rows
    .map(
      ({ l, pos }) => `<div class="bench-row ${l.is_target ? "me" : ""} ${pos === 1 && !l.is_target ? "lead" : ""}">
      <span class="br-name"><span class="br-pos">${pos}</span>${esc(l.name)}${l.is_target ? ' <span class="you-tag">You</span>' : ""}</span>
      <span class="br-bar"><i style="width:${Math.max(1.5, (l.count / max) * 100)}%"></i></span>
      <span class="br-val">${l.count}</span>
    </div>`,
    )
    .join("");
}

function beforeAfter(d: DashboardData): string {
  const s = d.simulation!;
  const fix = d.fixes?.find((f) => f.id === s.fix_id);
  const maxC = Math.max(1, s.after.count, s.before.count);
  // Panel widths follow the counts, so the bigger number takes more room.
  const wb = 28 + (s.before.count / maxC) * 22;
  const wa = 28 + (s.after.count / maxC) * 42;
  return `<section class="ba">
    <div class="ba-in">
      <h2 class="ba-h">${signed(s.lift_points)} points <span class="it">with one change</span></h2>
      <p class="ba-sub">${fix ? `“${esc(fix.title)}.” ` : ""}Predicted on ${s.held_out_prompts} guest questions the change wasn't tuned on, likely range ${signed(s.range[0])} to ${signed(s.range[1])} points.${s.real ? "" : " The range includes no change, so treat it as a maybe."}</p>
      <div class="ba-panels">
        <div class="ba-p before" style="flex-basis:${wb}%"><span>Today</span><b>${s.before.count} of ${s.before.of}</b><small>questions name you</small></div>
        <div class="ba-p after" style="flex-basis:${wa}%"><span>After the change <em>predicted</em></span><b>${s.after.count} of ${s.after.of}</b><small>questions name you</small></div>
      </div>
      ${fix ? `<a class="pill-btn light" href="#steps" data-open-fix="${esc(fix.id)}">See the change ${icon("arrow", "ic sm")}</a>` : ""}
    </div>
  </section>`;
}

function insightCard(i: Insight): string {
  return `<article class="why">
    <span class="why-ic">${icon(INSIGHT_ICON[i.kind])}</span>
    <h3>${esc(i.title)}</h3>
    <p>${esc(i.why)}</p>
    ${i.evidence?.length ? `<ul class="ev">${i.evidence
      .slice(0, 2)
      .map((e) => `<li>${e.quote ? `<q>${esc(e.quote.length > 140 ? `${e.quote.slice(0, 137)}…` : e.quote)}</q>` : ""}<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title ?? host(e.url))}</a></li>`)
      .join("")}</ul>` : ""}
    ${i.action ? `<a class="why-next" href="#steps">${esc(i.action)}</a>` : ""}
  </article>`;
}

// What AI says: review-style quotes in two columns; "Show more" opens a sheet.
function wireAnswers(d: DashboardData) {
  const me = d.business.name;
  const others = d.ladder.filter((l) => !l.is_target).map((l) => l.name);
  const box = document.getElementById("reviews")!;
  const more = document.getElementById("more-answers")!;
  let filter: "all" | "you" | "not" = "all";
  let all = false;

  const highlight = (s: string) => {
    let out = esc(s);
    for (const n of others.slice(0, 20)) out = out.split(esc(n)).join(`<mark class="them">${esc(n)}</mark>`);
    return out.split(esc(me)).join(`<mark class="you">${esc(me)}</mark>`);
  };
  const review = (a: AnswerView) => {
    const i = d.answers.indexOf(a);
    const plain = a.text.replace(/[#*_>`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
    const excerpt = excerptAround(plain, a.named_target ? me : (a.named[0] ?? ""));
    const namedLine = a.named_target
      ? `<span class="ok">${icon("check", "ic xs")} Named you</span>`
      : `<span class="no">Named ${a.named.length ? esc(a.named.slice(0, 2).join(", ")) : "no one"}${a.named.length > 2 ? ` +${a.named.length - 2}` : ""}</span>`;
    return `<article class="review">
      <header><span class="eng-av ${a.engine}">${ENGINE_SHORT[a.engine]}</span><div><b>${ENGINE[a.engine]}</b><span>“${esc(a.prompt)}”</span></div></header>
      <p class="rv-meta">${namedLine} · ${a.citations.length} source${a.citations.length === 1 ? "" : "s"}</p>
      <p class="rv-text">${highlight(excerpt)}</p>
      <button class="text-link" data-ans="${i}">Show more</button>
    </article>`;
  };
  const draw = () => {
    const list = d.answers.filter((a) => (filter === "all" ? true : filter === "you" ? a.named_target : !a.named_target));
    const shown = all ? list : list.slice(0, 6);
    box.innerHTML = shown.map(review).join("") || `<p class="sub">No answers here.</p>`;
    more.hidden = list.length <= 6 || all;
    more.textContent = `Show all ${list.length} answers`;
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
  more.addEventListener("click", () => {
    all = true;
    draw();
  });
  draw();
}

function excerptAround(text: string, name: string, len = 230): string {
  if (text.length <= len) return text;
  const at = name ? text.indexOf(name) : -1;
  if (at < 0) return `${text.slice(0, len).replace(/\s\S*$/, "")}…`;
  const start = Math.max(0, at - 70);
  let s = text.slice(start, start + len).replace(/\s\S*$/, "");
  if (start > 0) s = `…${s.replace(/^\S*\s/, "")}`;
  return `${s}…`;
}

function openAnswer(a: AnswerView, me: string, others: string[]) {
  document.getElementById("sheet-body")!.innerHTML = `
    <p class="kicker">${ENGINE[a.engine]}</p>
    <h3 class="sheet-h">“${esc(a.prompt)}”</h3>
    <div class="md">${renderMarkdown(a.text, { you: [me], others })}</div>
    ${a.citations.length ? `<p class="kicker">Sources it used</p><div class="src-chips">${a.citations
      .slice(0, 10)
      .map((c) => `<a class="src" href="${esc(c.url)}" target="_blank" rel="noopener" title="${esc(c.snippet ?? c.title ?? "")}"><span class="fav">${esc(host(c.url).charAt(0).toUpperCase())}</span>${esc(host(c.url))}</a>`)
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
  return `<section id="facts" class="wrap split facts">
    <div class="split-l">
      <p class="kicker">Your facts</p>
      <h2 class="h2">${a ? `AI gets ${a.correct} of ${a.measured} facts right` : "Confirm your details"}</h2>
      <p class="sub">Confirm what's true, and we'll check AI against it. Accuracy is scored on its own, never mixed into your visibility score.</p>
      ${wrong.length ? `<div class="wrongs" data-stagger=".wrong">${wrong
        .map(
          (w) => `<article class="wrong">
        <span class="w-tag ${w.label}">${esc(w.label_text)}</span>
        <p>AI says <b>${w.said ? esc(w.said) : "it isn't sure"}</b>. It's actually <b>${esc(w.truth)}</b>.</p>
        ${w.evidence ? `<p class="w-ev"><q>${esc(w.evidence.paragraph.length > 160 ? `${w.evidence.paragraph.slice(0, 157)}…` : w.evidence.paragraph)}</q> ${esc(host(w.evidence.url))}</p>` : ""}
      </article>`,
        )
        .join("")}</div>` : ""}
    </div>
    ${d.facts ? `<div class="info-card">
      <div class="ic-head"><span class="avatar lg">${esc(initials(d.business.name))}</span><div><b>${esc(d.business.name)}</b><span>${esc(d.business.address ?? d.area)}</span></div></div>
      ${d.facts
        .map(
          (f) => `<div class="fact ${f.disagree ? "warn" : ""}">
        <div class="f-main"><span class="f-k">${esc(f.label)}</span><span class="f-v">${esc(f.value)}</span>
        ${f.disagree ? `<span class="f-dis">${icon("alert", "ic xs")} ${f.sources.map((s) => `${esc(s.source)}: ${esc(s.value)}`).join(" · ")}</span>` : ""}</div>
        <div class="f-act">${f.disagree ? `<button class="sm-btn dark" data-confirm>Confirm</button>` : `<button class="sm-btn" data-confirm>Looks right</button>`}</div>
      </div>`,
        )
        .join("")}
    </div>` : ""}
  </section>`;
}

function stepsSection(fixes: FixView[]): string {
  return `<section id="steps" class="steps-band">
    <div class="wrap">
      <h2 class="h2">Your next steps</h2>
      <p class="sub">Each change was tested in our simulator before we suggest it. Nothing goes live until you publish it.</p>
      <div class="step-cards" data-stagger=".step-card">${fixes
        .map(
          (f) => `<button class="step-card ${f.what_if ? "whatif" : ""}" data-fix="${esc(f.id)}">
        ${icon(fixIcon(f), "ic step-ic")}
        <b>${esc(f.title)}</b>
        <span>${esc(f.where)}</span>
        ${f.lift_points !== undefined ? `<em class="${f.real ? "real" : ""}">${signed(f.lift_points)} pts predicted</em>` : f.what_if ? `<em class="wi">What-if</em>` : ""}
      </button>`,
        )
        .join("")}</div>
    </div>
  </section>`;
}

function wireSteps(d: DashboardData) {
  const open = (id: string) => {
    const f = d.fixes?.find((x) => x.id === id);
    if (!f) return;
    document.getElementById("sheet-body")!.innerHTML = `
      <span class="sheet-ic">${icon(fixIcon(f), "ic lg")}</span>
      <h3 class="sheet-h">${esc(f.title)}</h3>
      <p class="sub">${esc(f.why)}</p>
      <dl class="fix-dl">
        <div><dt>Where</dt><dd>${esc(f.where)}</dd></div>
        ${f.lift_points !== undefined ? `<div><dt>Predicted</dt><dd>${signed(f.lift_points)} points${f.range ? `, likely ${signed(f.range[0])} to ${signed(f.range[1])}` : ""}${f.real ? "" : ". Might not help"}</dd></div>` : ""}
        ${f.what_if ? `<div><dt>Note</dt><dd>A what-if: not something you can change directly.</dd></div>` : ""}
      </dl>
      <p class="kicker">Text to paste</p>
      <div class="paste"><p>${esc(f.text)}</p><button class="sm-btn dark" id="copy-fix">${icon("copy", "ic xs")} Copy</button></div>`;
    document.getElementById("copy-fix")!.addEventListener("click", async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      await navigator.clipboard.writeText(f.text).catch(() => undefined);
      b.textContent = "Copied";
    });
    openSheet();
  };
  document.querySelectorAll<HTMLElement>("[data-fix]").forEach((b) => b.addEventListener("click", () => open(b.dataset.fix!)));
  document.querySelectorAll<HTMLElement>("[data-open-fix]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.preventDefault();
      open(b.dataset.openFix!);
    }),
  );
}

// Test a change: the weekend-price screen. One huge number, one control.
function testSection(d: DashboardData): string {
  const opts = (d.fixes ?? []).filter((f) => f.lift_points !== undefined && !f.what_if);
  const base = d.visibility.mention;
  return `<section id="test" class="wrap test">
    <h2 class="h2">Test a change</h2>
    <p class="sub">Pick a change, or write your own, and see how often AI would name you. Predicted, before anything goes live.</p>
    <div class="test-num"><span id="test-n">${base.count}</span><span class="of"> of ${base.of}</span></div>
    <p class="test-line" id="test-line">answers would name you, the same as today</p>
    <div class="test-opts" role="radiogroup" data-stagger=".t-opt">
      <button class="t-opt on" data-t="none" role="radio" aria-checked="true"><span>No change</span><b>0</b></button>
      ${opts.map((f) => `<button class="t-opt" data-t="${esc(f.id)}" role="radio" aria-checked="false"><span>${esc(f.title)}</span><b>${signed(f.lift_points!)}</b></button>`).join("")}
    </div>
    <div class="own">
      <label for="own">Or describe your own change</label>
      <div class="own-row">
        <textarea id="own" rows="2" placeholder="e.g. Add to the website: “Kitchen open until midnight on Fridays and Saturdays.”"></textarea>
        <button class="dark-btn" id="own-go">Test it</button>
      </div>
      <p class="fine" id="own-msg"></p>
    </div>
  </section>`;
}

function wireTest(d: DashboardData) {
  const n = document.getElementById("test-n")!;
  const line = document.getElementById("test-line")!;
  const base = d.visibility.mention;
  let shown = base.count;
  const animateTo = (to: number) => {
    countTo(n, shown, to);
    shown = to;
  };
  document.querySelectorAll<HTMLButtonElement>(".t-opt").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".t-opt").forEach((x) => {
        x.classList.remove("on");
        x.setAttribute("aria-checked", "false");
      });
      b.classList.add("on");
      b.setAttribute("aria-checked", "true");
      const f = d.fixes?.find((x) => x.id === b.dataset.t);
      if (!f || f.lift_points === undefined) {
        animateTo(base.count);
        line.textContent = "answers would name you, the same as today";
        return;
      }
      const after = Math.max(0, Math.min(base.of, Math.round(base.count + (f.lift_points / 100) * base.of)));
      animateTo(after);
      line.textContent = `answers would name you (predicted ${signed(f.lift_points)} points${f.range ? `, likely ${signed(f.range[0])} to ${signed(f.range[1])}` : ""})`;
    }),
  );
  document.getElementById("own-go")!.addEventListener("click", async () => {
    const text = (document.getElementById("own") as HTMLTextAreaElement).value.trim();
    const msg = document.getElementById("own-msg")!;
    if (!text) {
      msg.textContent = "Write the change you'd make first.";
      return;
    }
    msg.textContent = "Testing…";
    const r = await simulateChange(text);
    msg.textContent = r.ok ? r.message : r.message || "Couldn't test that change right now.";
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

// Underline the tab for the section in view.
function wireTabs() {
  const links = [...document.querySelectorAll<HTMLAnchorElement>(".tabs a")];
  const obs = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) links.forEach((l) => l.classList.toggle("on", l.dataset.tab === e.target.id));
      }
    },
    { rootMargin: "-40% 0px -55% 0px" },
  );
  for (const l of links) {
    const s = document.getElementById(l.dataset.tab!);
    if (s) obs.observe(s);
  }
}

// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.has("sample")) {
  getSample().then(renderDashboard, (e) => renderStart(String(e)));
} else {
  renderStart();
}

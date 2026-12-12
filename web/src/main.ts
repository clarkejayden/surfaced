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
import { countTo, floatChips, growBars, lift, magnetic, progressTo, reveal, sheetIn, tactile, wordsIn } from "./motion.js";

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

const brand = () => `<div class="brand"><span class="mark"><i></i></span>Seora</div>`;

// ---------------------------------------------------------------------------
// Start (Standout hero)

/** The floating dark menu: high contrast against the light page. */
function navPill(opts: { links?: Array<[string, string]>; cta?: { id: string; label: string } }) {
  return `<header class="nav-wrap"><nav class="nav-pill">
    ${brand()}
    ${opts.links?.length ? `<div class="nav-links">${opts.links.map(([href, label]) => `<a href="${href}">${label}</a>`).join("")}</div>` : ""}
    ${opts.cta ? `<button class="nav-cta" id="${opts.cta.id}">${opts.cta.label}</button>` : ""}
  </nav></header>`;
}

// Questions guests ask, floating around the hero card.
const HERO_CHIPS: Array<[string, string, string]> = [
  ["Date night", "star", "c1"],
  ["Late-night eats", "clock", "c2"],
  ["Group dinners", "chat", "c3"],
  ["Cheap eats", "tag", "c4"],
  ["Natural wine", "spark", "c5"],
  ["Brunch", "pin", "c6"],
];

function renderStart(error?: string) {
  document.body.className = "warm";
  app.innerHTML = `
  ${navPill({ links: [["#how", "How it works"], ["?sample", "Sample report"]], cta: { id: "nav-check", label: "Check my business" } })}
  <main>
    <section class="hero">
      <h1 class="display">Be the place<br/>AI recommends.</h1>
      <p class="hero-sub mono">Guests now ask Google and ChatGPT where to eat. Seora shows what they hear about you, who gets picked instead, and what to change.</p>
      <form id="start-form" class="hero-form" autocomplete="off">
        <label class="hf-field"><span>Restaurant or bar</span><input id="biz" name="business" placeholder="e.g. Pastis" required /></label>
        <label class="hf-field"><span>Website, optional</span><input id="site" name="website" placeholder="yourplace.com" /></label>
        <button class="cta" type="submit">Check my business</button>
      </form>
      ${error ? `<p class="hero-error">${icon("alert", "ic sm")} ${esc(error)}</p>` : ""}
      <p class="hero-meta mono">Free · About two minutes · Nothing is published · <a href="?sample" id="sample-link">See a sample report</a></p>
    </section>

    <section class="stage" aria-hidden="true">
      ${HERO_CHIPS.map(([label, ic, pos]) => `<span class="float-chip ${pos}">${icon(ic, "ic xs")}${label}</span>`).join("")}
      <div class="stage-card">
        <video class="stage-video" src="/media/hero.mp4" poster="/media/hero.jpg" autoplay muted loop playsinline preload="metadata"></video>
        <div class="stage-shade"></div>
        <div class="stage-chat">
          <div class="bubble q">Best date-night spot near the Meatpacking District?</div>
          <div class="bubble a"><b>Lantern Room</b> for candlelight, or <b>Cobble &amp; Vine</b> for natural wine…</div>
        </div>
      </div>
    </section>

    <section class="how" id="how">
      <p class="eyebrow mono">How it works</p>
      <h2 class="h-lg">Three steps, about two minutes.</h2>
      <div class="how-grid" data-stagger=".how-card">
        <article class="how-card">
          <span class="step mono">01</span>
          <h3>We ask what your guests ask.</h3>
          <p>Dozens of real questions, on Google AI Mode and ChatGPT, from your neighbourhood.</p>
        </article>
        <article class="how-card">
          <span class="step mono">02</span>
          <h3>You see who gets picked, and why.</h3>
          <div class="mini bars" data-bars>
            ${(
              [
                ["Lantern Room", 60, false],
                ["Pier Nine", 40, false],
                ["Your place", 20, true],
              ] as const
            )
              .map(([n, w, me]) => `<div class="mb ${me ? "me" : ""}"><span>${n}</span><i><b style="width:${w}%"></b></i></div>`)
              .join("")}
          </div>
        </article>
        <article class="how-card">
          <span class="step mono">03</span>
          <h3>You test a fix before it goes live.</h3>
          <div class="mini fx"><span>Add your late hours</span><b>2 → 3 of 8</b></div>
        </article>
      </div>
    </section>

    <section class="closer">
      <h2 class="h-lg">Find out what AI tells your guests.</h2>
      <button class="cta" id="closer-check">Check my business</button>
    </section>
  </main>`;
  const focusForm = () => {
    document.getElementById("biz")!.focus();
    document.querySelector(".hero-form")!.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  document.getElementById("nav-check")!.addEventListener("click", focusForm);
  document.getElementById("closer-check")!.addEventListener("click", focusForm);
  document.getElementById("start-form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const business = (document.getElementById("biz") as HTMLInputElement).value.trim();
    let website = (document.getElementById("site") as HTMLInputElement).value.trim();
    if (website && !/^https?:\/\//.test(website)) website = `https://${website}`;
    if (business) void runLive(business, website || undefined);
  });
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="?sample"]'))
    a.addEventListener("click", (e) => {
      e.preventDefault();
      void runLive("Harbor Test Kitchen", undefined, true);
    });
  // No video file yet: keep the card's gradient instead of a broken player.
  const video = document.querySelector<HTMLVideoElement>(".stage-video")!;
  video.addEventListener("error", () => video.remove(), { once: true });
  wordsIn(document.querySelector(".hero .display"));
  reveal(".hero-sub, .hero-form, .hero-meta, .stage-card, .how .eyebrow, .how .h-lg, .how-grid, .closer");
  floatChips(".float-chip");
  growBars(".mini.bars .mb b");
  tactile(".cta, .nav-cta");
  magnetic(".nav-cta, .hero-form .cta");
}

// ---------------------------------------------------------------------------
// Checking: one sentence, one bar, one short status line.

async function runLive(business: string, website?: string, sample = false) {
  document.body.className = "warm";
  app.innerHTML = `
  ${navPill({})}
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
// Results. Design rules for this page:
//  1. One question per section, answered in its heading as a plain sentence.
//  2. A number is always shown next to what it's compared with, never alone.
//  3. One next step, always visible; everything else supports it.
//  4. Left-aligned, one column of reading, a consistent 8px spacing grid.
//  5. No navigation chrome: the page is short enough to scroll.

function renderDashboard(d: DashboardData) {
  document.body.className = "";
  const v = d.visibility;
  const ver = verdict(v.mention.rate);
  const me = d.business.name;
  const top = d.ladder.find((l) => !l.is_target);
  const others = d.ladder.filter((l) => !l.is_target);
  const avg = others.length ? Math.round(others.reduce((s, l) => s + l.count, 0) / others.length) : 0;
  const fixes = (d.fixes ?? []).filter((f) => !f.what_if);
  const best = d.fixes?.find((f) => f.id === d.simulation?.fix_id) ?? fixes[0];
  const wrong = d.accuracy?.items.filter((i) => i.label !== "correct") ?? [];

  app.innerHTML = `
  ${navPill({ cta: { id: "again", label: "New check" } })}

  <main class="page">
    <section class="summary">
      <div class="sum-main">
        <p class="kicker">${esc(cap(d.area))} · ${d.source === "sample" ? "sample report" : new Date(d.generated_at).toLocaleDateString(undefined, { month: "long", day: "numeric" })}</p>
        <h1 class="sum-h">AI recommends you in <span class="num">${v.mention.count} of ${v.mention.of}</span> searches.${top ? ` <span class="muted">${esc(top.name)} gets ${top.count}.</span>` : ""}</h1>
        <p class="sum-sub">${ver.line}</p>
        ${best ? nextStep(d, best) : ""}
      </div>
      <aside class="sum-side">
        <p class="side-h">Named in ${v.mention.of} AI answers</p>
        <div class="cmp" data-bars>
          ${cmpRow(top?.name ?? "Top nearby", top?.count ?? 0, v.mention.of, "lead")}
          ${cmpRow("You", v.mention.count, v.mention.of, "me")}
          ${cmpRow("Average nearby", avg, v.mention.of, "")}
        </div>
        <dl class="facts-mini">
          ${v.engines
            .map((e) => {
              const c = v.by_engine[e];
              return c ? `<div><dt>${ENGINE[e]}</dt><dd><span class="num">${c.count}</span> of ${c.of}</dd></div>` : "";
            })
            .join("")}
          <div><dt>Linked your website</dt><dd><span class="num">${v.citation.count}</span> of ${v.citation.of}</dd></div>
          ${d.accuracy ? `<div><dt>Facts AI gets right</dt><dd><span class="num">${d.accuracy.correct}</span> of ${d.accuracy.measured}${wrong.length ? ` <a href="#facts">Review</a>` : ""}</dd></div>` : ""}
        </dl>
        <button class="text-link small" id="how">How we count</button>
        <p class="how-box" id="how-box" hidden>We asked ${v.engines.map((e) => ENGINE[e]).join(" and ")} ${v.prompts} questions guests ask${v.runs_per_prompt > 1 ? `, ${v.runs_per_prompt} times each` : ""}, and counted the answers that name you.${v.rows.error ? ` ${v.rows.error} answers failed and aren't counted.` : ""} Accuracy is scored separately.</p>
      </aside>
    </section>
    ${d.source === "sample" ? `<p class="sample-note">${icon("alert", "ic xs")} Sample report: a made-up restaurant and made-up answers, run through the real scoring.</p>` : ""}

    <section class="sec">
      <header class="sec-h">
        <h2>${top ? `${esc(top.name)} is recommended most nearby` : "Who AI recommends nearby"}</h2>
        <p>How often each place is named, and which kinds of questions you're missing.</p>
      </header>
      <div class="two" data-stagger=".panel, .wrongs, .info-card">
        <div class="panel" data-bars>${ladderRows(d)}</div>
        <div class="panel">
          <p class="panel-h">By what guests ask</p>
          ${d.by_intent
            .map(
              (i) => `<div class="intent-row ${i.count === 0 ? "zero" : ""}"><span>${esc(cap(i.label))}</span><span class="dots">${Array.from({ length: i.of }, (_, k) => `<i class="${k < i.count ? "on" : ""}"></i>`).join("")}</span><span class="num">${i.count}/${i.of}</span></div>`,
            )
            .join("")}
        </div>
      </div>
    </section>

    ${d.insights.length ? `<section class="sec">
      <header class="sec-h"><h2>Why others get picked</h2><p>What we found in the answers, and the pages AI read to write them.</p></header>
      <div class="reasons" data-stagger=".reason">${d.insights.map(reasonRow).join("")}</div>
    </section>` : ""}

    <section class="sec" id="answers">
      <header class="sec-h row">
        <div><h2>What AI actually says</h2><p>Real answers, word for word.</p></div>
        <div class="seg" role="tablist">
          <button class="on" data-f="all">All</button>
          <button data-f="you">Named you</button>
          <button data-f="not">Didn't</button>
        </div>
      </header>
      <div class="quotes" id="reviews"></div>
      <button class="outline-btn" id="more-answers" hidden>Show all answers</button>
    </section>

    ${d.facts || d.accuracy ? factsSection(d) : ""}
    ${fixes.length || d.fixes?.length ? fixSection(d) : ""}

    <footer class="foot">${d.source === "sample" ? "Sample data, made up for illustration." : `Checked ${new Date(d.generated_at).toLocaleString()}.`} Predicted numbers come from our simulator, which reads the same pages AI cites.</footer>
  </main>
  <div class="sheet" id="sheet" hidden><div class="sheet-card" role="dialog" aria-modal="true"><button class="sheet-x" id="sheet-x" aria-label="Close">×</button><div id="sheet-body"></div></div></div>`;

  wireAnswers(d);
  wireFixes(d);
  wireFacts();
  wordsIn(document.querySelector(".sum-h"));
  growBars(".cmp-bar i, .br-bar i");
  reveal(".sum-side, .next, .sec-h, .two, .reasons, .quotes, .fix-wrap");
  tactile(".round-btn, .dark-btn, .sm-btn, .outline-btn, .seg button, .fix-opt, .pill-btn");
  magnetic(".next .dark-btn, #again");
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
      document.getElementById("fixes")?.scrollIntoView({ behavior: "smooth" });
    }),
  );
  window.scrollTo({ top: 0 });
}

function nextStep(d: DashboardData, f: FixView): string {
  const s = d.simulation?.fix_id === f.id ? d.simulation : undefined;
  return `<div class="next">
    <span class="next-ic">${icon(fixIcon(f))}</span>
    <div class="next-body">
      <p class="next-k">Your best next step</p>
      <p class="next-t">${esc(f.title)}</p>
      <p class="next-s">${s ? `Predicted to take you from ${s.before.count} to ${s.after.count} of ${s.after.of} test questions.` : f.lift_points !== undefined ? `Predicted ${signed(f.lift_points)} points.` : esc(f.where)}</p>
    </div>
    <button class="dark-btn" data-goto-fix="${esc(f.id)}">See the change</button>
  </div>`;
}

function cmpRow(name: string, count: number, of: number, cls: string): string {
  return `<div class="cmp-row ${cls}"><span class="cmp-n">${esc(name)}</span><span class="cmp-bar"><i style="width:${Math.max(1.5, of ? (count / of) * 100 : 0)}%"></i></span><span class="num">${count}</span></div>`;
}

function ladderRows(d: DashboardData): string {
  const max = Math.max(1, ...d.ladder.map((l) => l.count));
  const shown = d.ladder.slice(0, 7);
  const meRow = d.ladder.find((l) => l.is_target);
  const rows = shown.map((l, i) => ({ l, pos: i + 1 }));
  if (meRow && !shown.includes(meRow)) rows.push({ l: meRow, pos: d.ladder.indexOf(meRow) + 1 });
  return `<p class="panel-h">Places named most</p>${rows
    .map(
      ({ l, pos }) => `<div class="bench-row ${l.is_target ? "me" : ""}">
      <span class="br-name"><span class="br-pos">${pos}</span>${esc(l.name)}${l.is_target ? ' <span class="you-tag">You</span>' : ""}</span>
      <span class="br-bar"><i style="width:${Math.max(1.5, (l.count / max) * 100)}%"></i></span>
      <span class="num">${l.count}</span>
    </div>`,
    )
    .join("")}`;
}

function reasonRow(i: Insight): string {
  const ev = i.evidence?.[0];
  return `<article class="reason">
    <span class="reason-ic">${icon(INSIGHT_ICON[i.kind])}</span>
    <div>
      <h3>${esc(i.title)}</h3>
      <p>${esc(i.why)}</p>
      ${ev ? `<p class="reason-ev">${ev.quote ? `“${esc(ev.quote.length > 120 ? `${ev.quote.slice(0, 117)}…` : ev.quote)}” ` : ""}<a href="${esc(ev.url)}" target="_blank" rel="noopener">${esc(ev.title ?? host(ev.url))}</a></p>` : ""}
    </div>
  </article>`;
}

// What AI says: quotes in two columns; "Show more" opens a sheet.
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
  const quote = (a: AnswerView) => {
    const i = d.answers.indexOf(a);
    const plain = a.text.replace(/[#*_>`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
    const excerpt = excerptAround(plain, a.named_target ? me : (a.named[0] ?? ""), 200);
    return `<article class="quote">
      <p class="q-meta"><span class="eng-dot ${a.engine}"></span>${ENGINE[a.engine]} · ${a.named_target ? `<span class="ok">named you</span>` : "didn't name you"}</p>
      <p class="q-ask">“${esc(a.prompt)}”</p>
      <p class="q-text">${highlight(excerpt)}</p>
      <button class="text-link small" data-ans="${i}">Read the full answer</button>
    </article>`;
  };
  const draw = () => {
    const list = d.answers.filter((a) => (filter === "all" ? true : filter === "you" ? a.named_target : !a.named_target));
    const shown = all ? list : list.slice(0, 4);
    box.innerHTML = shown.map(quote).join("") || `<p class="muted">No answers here.</p>`;
    more.hidden = list.length <= 4 || all;
    more.textContent = `Show all ${list.length}`;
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
  const start = Math.max(0, at - 60);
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
  return `<section id="facts" class="sec">
    <header class="sec-h"><h2>${a ? `AI gets ${a.correct} of ${a.measured} facts right about you` : "Your details"}</h2><p>Confirm what's true and we'll check AI against it. This is scored separately from how often you're recommended.</p></header>
    <div class="two" data-stagger=".panel, .wrongs, .info-card">
      <div class="wrongs" data-stagger=".wrong">${wrong
        .map(
          (w) => `<article class="wrong">
        <span class="w-tag ${w.label}">${esc(w.label_text)}</span>
        <p>AI says <b>${w.said ? esc(w.said) : "it isn't sure"}</b>. It's actually <b>${esc(w.truth)}</b>.</p>
        ${w.evidence ? `<p class="w-ev">From ${esc(host(w.evidence.url))}: “${esc(w.evidence.paragraph.length > 120 ? `${w.evidence.paragraph.slice(0, 117)}…` : w.evidence.paragraph)}”</p>` : ""}
      </article>`,
        )
        .join("") || `<p class="muted">Nothing wrong found.</p>`}</div>
      ${d.facts ? `<div class="info-card">${d.facts
        .map(
          (f) => `<div class="fact ${f.disagree ? "warn" : ""}">
        <div class="f-main"><span class="f-k">${esc(f.label)}</span><span class="f-v">${esc(f.value)}</span>
        ${f.disagree ? `<span class="f-dis">${icon("alert", "ic xs")} Sources disagree: ${f.sources.map((s) => `${esc(s.source)} ${esc(s.value)}`).join(" · ")}</span>` : ""}</div>
        <div class="f-act">${f.disagree ? `<button class="sm-btn dark" data-confirm>Confirm</button>` : `<button class="sm-btn" data-confirm>Looks right</button>`}</div>
      </div>`,
        )
        .join("")}</div>` : ""}
    </div>
  </section>`;
}

// Fixes and "test a change" in one place: pick a fix on the left, see its
// predicted effect and the text to paste on the right.
function fixSection(d: DashboardData): string {
  const list = d.fixes ?? [];
  const base = d.visibility.mention;
  return `<section id="fixes" class="sec">
    <header class="sec-h"><h2>Fixes, tested before you publish</h2><p>Pick one to see what it would change. Each was run through our simulator on questions it wasn't tuned on.</p></header>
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
      <div class="paste"><p>${esc(f.text)}</p><button class="sm-btn" id="copy-fix">${icon("copy", "ic xs")} Copy</button></div>`;
    const a = document.getElementById("fd-after");
    if (a && after !== undefined) {
      countTo(a, shownAfter, after);
      shownAfter = after;
    }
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
// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.has("sample")) {
  getSample().then(renderDashboard, (e) => renderStart(String(e)));
} else {
  renderStart();
}

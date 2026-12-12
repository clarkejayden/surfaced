/**
 * Surfaced start page and logo intro, still rendered as HTML strings. React
 * (App.tsx) owns the screens and mounts this into its own element; the
 * checking screen (Checking.tsx) and the dashboard (Dashboard.tsx) are React.
 *
 * One design language throughout: white, General Sans, 1px hairlines, 10px
 * tiles and pill buttons. Lavender marks the next step; violet marks "you".
 * The results view is laid out like a calm finance app (rail, search bar,
 * greeting, tiles, tables). The start page uses the same parts, a live
 * preview of the real Pastis report, and unDraw illustrations (MIT).
 */
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { getReport } from "./api.js";
import { esc } from "./md.js";
import { growBars, reveal, tactile, wordsIn } from "./motion.js";
import { icon, pct } from "./shared.js";

/** Where to go next; App.tsx supplies it. */
export interface Nav {
  check(run: { business: string; website?: string; sample?: boolean; mode?: "fast" | "full" }): void;
  home(error?: string): void;
}

let app: HTMLElement;
let nav: Nav;

/** The Surfaced wordmark: the S sits in its lavender tile (logo: web/public/media/surfaced.jpg). */
const brand = () => `<div class="brand"><span class="mark">S</span>urfaced</div>`;

// ---------------------------------------------------------------------------
// Start. Same language as the app: white, General Sans, hairlines, 10px tiles,
// lavender for the next step and violet only for "you". Illustrations are
// unDraw (MIT), recoloured to the brand palette.

const ill = (name: string, alt = "") => `<img class="ill" src="/illustrations/${name}.svg" alt="${alt}" loading="lazy" />`;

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

export function renderStart(el: HTMLElement, to: Nav, error?: string) {
  app = el;
  nav = to;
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
      <div class="s-hero-art">${ill("location-search", "Someone searching a map for a place to eat")}</div>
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
    if (business) nav.check({ business, website: website || undefined, mode: full ? "full" : "fast" });
  });
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="?sample"]'))
    a.addEventListener("click", (e) => {
      e.preventDefault();
      nav.check({ business: "Harbor Test Kitchen", sample: true });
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

/**
 * The Surfaced logo reveal (web/public/media/surfaced.mp4), once per session,
 * over the start page. Any click or key skips it. With reduced motion on, the
 * finished wordmark (the video's last frame) shows for a moment and fades.
 */
export function intro() {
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

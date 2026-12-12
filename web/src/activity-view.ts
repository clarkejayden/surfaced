/**
 * The checking screen as a live agent feed. Pattern after beUI's Agent
 * Activity (beui.dev/components/agents/agent-activity): one disclosure whose
 * status row reads "Working… 0:42" while the run streams and folds to
 * "Checked 24 answers in 1:52" when it ends; steps get a check, searches show
 * the query with what came back, the list follows the newest item until the
 * reader scrolls. Ported to Motion's vanilla API: this app has no React.
 *
 * Beside it, "Findings so far" adds up the evidence as it lands, so the owner
 * learns who AI picks instead of them within seconds, not at the two-minute mark.
 */
import type { Activity } from "../../src/pipeline/activity.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { esc } from "./md.js";
import { progressTo } from "./motion.js";
import { animate } from "motion";

const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const mono = (d: string) => `<span class="fav" aria-hidden="true">${esc(d.charAt(0).toUpperCase())}</span>`;

type Answer = Extract<Activity, { kind: "answer" }>;

export interface ActivityFeed {
  onEvent(e: ProgressEvent): void;
  /** Stop the clock and fold the feed into its summary. */
  finish(ok: boolean): void;
}

export function mountActivity(root: HTMLElement, business: string): ActivityFeed {
  root.innerHTML = `
    <section class="feed" aria-label="What we're doing">
      <button class="act-head" type="button" aria-expanded="true" disabled>
        <span class="act-dot" aria-hidden="true"></span>
        <span class="act-label shimmer">Starting…</span>
        <span class="act-time num">0:00</span>
        <svg class="act-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
      <div class="act-body"><ol class="act-list" role="log" aria-live="polite"></ol></div>
    </section>
    <aside class="finds" aria-label="Findings so far">
      <p class="eyebrow">Findings so far</p>
      <div class="fd-score"><b class="num" id="f-you">0</b><span>of <b class="num" id="f-of">0</b> answers named ${esc(business)}</span></div>
      <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i id="f-bar"></i></div>
      <div class="fd-sec" hidden id="f-rivals-s"><h3>Picked instead</h3><ol class="fd-rank" id="f-rivals"></ol></div>
      <div class="fd-sec" hidden id="f-sites-s"><h3>Sites AI cites</h3><div class="fd-sites" id="f-sites"></div></div>
      <div class="fd-sec" hidden id="f-quote-s"><h3>Latest proof</h3><blockquote class="fd-quote" id="f-quote"></blockquote><p class="fine" id="f-quote-src"></p></div>
    </aside>`;

  const head = root.querySelector<HTMLButtonElement>(".act-head")!;
  const label = root.querySelector<HTMLElement>(".act-label")!;
  const time = root.querySelector<HTMLElement>(".act-time")!;
  const body = root.querySelector<HTMLElement>(".act-body")!;
  const list = root.querySelector<HTMLOListElement>(".act-list")!;
  const bar = root.querySelector<HTMLElement>("#f-bar")!;

  const started = performance.now();
  const elapsed = () => (performance.now() - started) / 1000;
  const tick = window.setInterval(() => (time.textContent = clock(elapsed())), 1000);

  // Follow the newest item unless the reader has scrolled up to read.
  let follow = true;
  body.addEventListener("scroll", () => (follow = body.scrollHeight - body.scrollTop - body.clientHeight < 24));
  const add = (html: string) => {
    list.querySelector(".act-item.active")?.classList.replace("active", "complete");
    list.insertAdjacentHTML("beforeend", html);
    const el = list.lastElementChild as HTMLElement;
    if (!reduced()) animate(el, { opacity: [0, 1], y: [6, 0], filter: ["blur(3px)", "blur(0px)"] }, { duration: 0.35, ease: [0.16, 1, 0.3, 1] });
    if (follow) body.scrollTo({ top: body.scrollHeight, behavior: reduced() ? "auto" : "smooth" });
    return el;
  };
  const step = (text: string, meta = "", extra = "") =>
    add(`<li class="act-item step active"><span class="act-mark" aria-hidden="true"></span><div class="act-main"><p>${text}</p>${extra}</div>${meta ? `<span class="act-meta">${meta}</span>` : ""}</li>`);

  // Running tallies for the findings panel.
  let answers = 0;
  let namedYou = 0;
  let expected = 0;
  const rivals = new Map<string, number>();
  const sites = new Map<string, number>();

  const renderFindings = (a: Answer) => {
    root.querySelector("#f-you")!.textContent = String(namedYou);
    root.querySelector("#f-of")!.textContent = String(answers);
    if (expected) progressTo(bar, Math.min(100, (answers / expected) * 100));

    const top = [...rivals].sort((x, y) => y[1] - x[1]).slice(0, 4);
    if (top.length) {
      const max = top[0]![1];
      root.querySelector("#f-rivals-s")!.removeAttribute("hidden");
      root.querySelector("#f-rivals")!.innerHTML = top
        .map(([n, c]) => `<li><span>${esc(n)}</span><i style="--w:${(c / max) * 100}%"></i><b class="num">${c}</b></li>`)
        .join("");
    }
    const topSites = [...sites].sort((x, y) => y[1] - x[1]).slice(0, 6);
    if (topSites.length) {
      root.querySelector("#f-sites-s")!.removeAttribute("hidden");
      root.querySelector("#f-sites")!.innerHTML = topSites.map(([d, c]) => `<span class="cite-site">${mono(d)}${esc(d)}<b class="num">${c}</b></span>`).join("");
    }
    if (a.quote) {
      root.querySelector("#f-quote-s")!.removeAttribute("hidden");
      root.querySelector("#f-quote")!.innerHTML = `“${highlight(a.quote, a.named, business)}”`;
      root.querySelector("#f-quote-src")!.textContent = `${ENGINE[a.engine] ?? a.engine}, asked “${a.query}”`;
    }
  };

  const answerItem = (a: Answer) => {
    const names = a.named.length
      ? a.named.map((n) => `<span class="place ${n === business ? "me" : ""}">${esc(n)}</span>`).join("") + (a.more_named ? `<span class="more">+${a.more_named}</span>` : "")
      : `<span class="muted">No places named</span>`;
    const srcs = a.sources.length
      ? `<div class="act-srcs">${a.sources.map((s) => `<span class="cite" title="${esc(s.title ?? s.domain)}">${mono(s.domain)}${esc(s.domain)}</span>`).join("")}${a.more_sources ? `<span class="more">+${a.more_sources} more</span>` : ""}</div>`
      : "";
    add(`<li class="act-item search complete">
      <span class="act-mark eng ${a.engine}" aria-hidden="true"></span>
      <div class="act-main">
        <p class="act-q"><span class="muted">${esc(ENGINE[a.engine] ?? a.engine)}</span> “${esc(a.query)}”</p>
        <div class="places">${names}</div>
        ${srcs}
      </div>
      <span class="pill ${a.named_target ? "yes" : "no"}">${a.named_target ? "Named you" : "Not you"}</span>
    </li>`);
  };

  const onEvent = (e: ProgressEvent) => {
    const a = e.data as Activity | undefined;
    switch (a?.kind) {
      case "found":
        step(`Found <b>${esc(a.name)}</b>${a.address ? ` · ${esc(a.address)}` : ""}`, a.rating ? `${a.rating}★` : "");
        label.textContent = "Looking you up…";
        return;
      case "rivals":
        step(
          `${a.total} places nearby compete for the same guests`,
          "",
          `<div class="places">${a.names.map((n) => `<span class="place">${esc(n)}</span>`).join("")}${a.total > a.names.length ? `<span class="more">+${a.total - a.names.length}</span>` : ""}</div>`,
        );
        return;
      case "page":
        step(a.ok ? `Read <b>${esc(new URL(a.url).hostname.replace(/^www\./, ""))}</b>` : "Your website didn't load for us", a.words ? `${a.words.toLocaleString("en-US")} words` : "");
        return;
      case "screenshot": {
        const host = new URL(a.url).hostname.replace(/^www\./, "");
        add(`<li class="act-item shot complete"><span class="act-mark" aria-hidden="true"></span><div class="act-main">
          <p>Your homepage, as a guest sees it</p>
          <figure class="browser"><figcaption><i></i><i></i><i></i><span>${esc(host)}</span></figcaption><img src="${esc(a.image)}" alt="Screenshot of ${esc(host)}" loading="lazy"></figure>
        </div></li>`);
        return;
      }
      case "plan":
        expected = a.total;
        label.textContent = `Asking ${a.engines.map((x) => ENGINE[x] ?? x).join(" and ")}…`;
        step(`Asking AI <b class="num">${a.total}</b> questions guests ask`, a.engines.map((x) => ENGINE[x] ?? x).join(" · "));
        return;
      case "missed":
        add(`<li class="act-item search missed"><span class="act-mark" aria-hidden="true"></span><div class="act-main"><p class="act-q"><span class="muted">${esc(ENGINE[a.engine] ?? a.engine)}</span> “${esc(a.query)}”</p></div><span class="pill">No answer</span></li>`);
        return;
      case "answer":
        expected = a.of;
        answers++;
        if (a.named_target) namedYou++;
        for (const n of a.named) if (n !== business) rivals.set(n, (rivals.get(n) ?? 0) + 1);
        for (const s of a.sources) sites.set(s.domain, (sites.get(s.domain) ?? 0) + 1);
        label.textContent = `Reading AI answers · ${a.done} of ${a.of}`;
        answerItem(a);
        renderFindings(a);
        return;
    }
    if (e.step === "error") step(esc(e.message));
    else if (e.step !== "done" && e.message) step(esc(e.message));
  };

  const finish = (ok: boolean) => {
    window.clearInterval(tick);
    list.querySelector(".act-item.active")?.classList.replace("active", "complete");
    root.querySelector(".feed")!.classList.add("done");
    label.classList.remove("shimmer");
    label.textContent = ok ? `Checked ${answers} answer${answers === 1 ? "" : "s"} in ${clock(elapsed())}` : "Stopped";
    time.textContent = "";
    progressTo(bar, 100);
    // Completed: the disclosure becomes the reader's to open and close.
    head.disabled = false;
    head.addEventListener("click", () => {
      const open = head.getAttribute("aria-expanded") !== "true";
      head.setAttribute("aria-expanded", String(open));
      body.hidden = !open;
      if (open) body.scrollTop = 0;
    });
  };

  return { onEvent, finish };
}

/** Bold the business names inside a quoted sentence; the owner's own name in their colour. */
function highlight(quote: string, names: string[], me: string): string {
  let html = esc(quote);
  for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const safe = esc(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    html = html.replace(new RegExp(safe, "i"), (m) => `<b class="${n === me ? "me" : ""}">${m}</b>`);
  }
  return html;
}

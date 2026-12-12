/**
 * Surfaced owner dashboard. Three views: start (one question), the live
 * check (plain steps streaming in), and the results page, ordered as the
 * owner reads it: the score, the before and after, where you rank, why
 * others win, what AI says, your facts, fixes, and trying a change.
 * Design rules: the six tests on the "Surfaced UI references" board.
 */
import "./styles.css";
import type { AnswerView, Count, DashboardData, FixView, Insight } from "../../src/pipeline/dashboard.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getSample, simulateChange, startRun } from "./api.js";
import { esc, renderMarkdown } from "./md.js";

const app = document.getElementById("app")!;
const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };

const pct = (c: Count) => (c.rate === null ? "–" : `${Math.round(c.rate * 100)}%`);
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

function verdict(rate: number | null): { word: string; line: string } {
  if (rate === null) return { word: "Not measured", line: "No answers came back to score." };
  if (rate === 0) return { word: "Not recommended yet", line: "AI doesn't suggest you yet when customers ask what's nearby." };
  if (rate < 0.2) return { word: "Rarely recommended", line: "Most of the time, AI sends customers somewhere else." };
  if (rate < 0.4) return { word: "Sometimes recommended", line: "You're in the conversation, but not the first name AI reaches for." };
  if (rate < 0.6) return { word: "Often recommended", line: "AI suggests you regularly. A few gaps are worth closing." };
  return { word: "A local favourite", line: "AI recommends you in most answers. Keep your facts fresh." };
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

// ---------------------------------------------------------------------------
// Start

function renderStart(error?: string) {
  app.innerHTML = `
  <main class="start">
    <div class="brand"><span class="dot"></span>Surfaced</div>
    <section class="start-card">
      <div class="progress"><span class="on"></span><span></span><span></span></div>
      <h1 class="serif">Which restaurant or bar should we check?</h1>
      <p class="lede">We'll ask Google AI Mode and ChatGPT what customers ask near the Meatpacking District, and show you where you stand. It takes about two minutes.</p>
      <form id="start-form" autocomplete="off">
        <label class="field">
          <span>Your business name</span>
          <input id="biz" name="business" placeholder="e.g. Pastis" required />
        </label>
        <label class="field optional">
          <span>Website <em>(optional)</em></span>
          <input id="site" name="website" placeholder="yourplace.com" />
        </label>
        ${error ? `<p class="error">${esc(error)}</p>` : ""}
        <button class="btn primary" type="submit">Check what AI says</button>
      </form>
      <button class="link" id="sample">Or see a sample report</button>
    </section>
    <ol class="how">
      <li><b>Ask</b> the questions your customers ask AI.</li>
      <li><b>See</b> who gets recommended, and why.</li>
      <li><b>Test</b> fixes before you publish anything.</li>
    </ol>
  </main>`;
  document.getElementById("start-form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const business = (document.getElementById("biz") as HTMLInputElement).value.trim();
    let website = (document.getElementById("site") as HTMLInputElement).value.trim();
    if (website && !/^https?:\/\//.test(website)) website = `https://${website}`;
    if (business) void runLive(business, website || undefined);
  });
  document.getElementById("sample")!.addEventListener("click", () => void runLive("Harbor Test Kitchen", undefined, true));
}

// ---------------------------------------------------------------------------
// Live check

async function runLive(business: string, website?: string, sample = false) {
  app.innerHTML = `
  <main class="live">
    <div class="brand"><span class="dot"></span>Surfaced</div>
    <section class="live-card">
      <div class="progress"><span class="on"></span><span class="on"></span><span></span></div>
      <h1 class="serif" id="live-title">Asking AI where to eat near you…</h1>
      <div class="tallies">
        <div><b id="t-asked">0</b><span>questions asked</span></div>
        <div><b id="t-you">0</b><span>named you</span></div>
        <div><b id="t-others">0</b><span>named others</span></div>
      </div>
      <ol class="steps" id="steps"></ol>
    </section>
  </main>`;
  const steps = document.getElementById("steps")!;
  let asked = 0, you = 0, others = 0;
  const onEvent = (e: ProgressEvent) => {
    const d = (e.data ?? {}) as { named_target?: boolean };
    if (e.step === "audit" && d.named_target !== undefined) {
      asked++;
      d.named_target ? you++ : others++;
      document.getElementById("t-asked")!.textContent = String(asked);
      document.getElementById("t-you")!.textContent = String(you);
      document.getElementById("t-others")!.textContent = String(others);
    }
    for (const li of steps.querySelectorAll("li.now")) li.classList.replace("now", "past");
    const li = document.createElement("li");
    li.className = e.step === "error" ? "err" : e.step === "done" ? "past done" : "now";
    li.textContent = e.message;
    steps.appendChild(li);
    li.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (e.step === "done") document.getElementById("live-title")!.textContent = "Done. Here's what we found.";
  };
  try {
    const { run_id } = await startRun(business, { website, sample });
    const data = await followRun(run_id, onEvent);
    await new Promise((r) => setTimeout(r, 700));
    renderDashboard(data);
  } catch (err) {
    renderStart(err instanceof Error ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Dashboard

function renderDashboard(d: DashboardData) {
  const v = d.visibility;
  const ver = verdict(v.mention.rate);
  const me = d.business.name;
  const firstName = me.split(" ")[0];
  const top = d.ladder.find((l) => !l.is_target);

  app.innerHTML = `
  ${d.source === "sample" ? `<div class="banner">Sample data: a made-up restaurant and made-up answers, to show how Surfaced works. <button class="link" id="restart">Check a real business</button></div>` : ""}
  <header class="top">
    <div class="w top-in">
      <div class="brand"><span class="dot"></span>Surfaced</div>
      <nav>
        <a href="#score">Score</a><a href="#rank">Where you rank</a><a href="#why">Why others win</a>
        <a href="#says">What AI says</a>${d.facts || d.accuracy ? `<a href="#facts">Your facts</a>` : ""}${d.fixes ? `<a href="#fixes">Fixes</a>` : ""}<a href="#try">Try a change</a>
      </nav>
    </div>
  </header>
  <main class="w dash">
    <section class="hello">
      <p class="eyebrow">${greeting()}${d.source === "sample" ? "" : `, ${esc(firstName ?? "")}`}</p>
      <h1 class="serif">AI recommended ${esc(me)} in <span class="acc">${v.mention.count} of ${v.mention.of}</span> searches near ${esc(d.area)}.</h1>
      <p class="lede">${top ? `${esc(top.name)} was recommended in ${top.count}.` : ""} ${d.insights[0] ? `The biggest gap: ${esc(lowerFirst(d.insights[0].title))}.` : ""}</p>
      <div class="cta-row">
        ${d.fixes ? `<a class="btn primary" href="#fixes">See your fixes</a>` : ""}<a class="btn" href="#why">See why</a>
      </div>
    </section>

    <section id="score" class="score-card">
      <div class="score-main">
        <div class="big">${pct(v.mention)}</div>
        <div>
          <h2>${ver.word}</h2>
          <p>${ver.line}</p>
          <p class="fine">Named in ${v.mention.count} of ${v.mention.of} AI answers · ${v.prompts} customer questions × ${v.engines.length} engine${v.engines.length > 1 ? "s" : ""}${v.runs_per_prompt > 1 ? ` × ${v.runs_per_prompt} runs` : ""}${v.rows.error ? ` · ${v.rows.error} didn't answer and aren't counted` : ""}</p>
        </div>
      </div>
      <dl class="parts">
        ${v.engines
          .map((e) => {
            const c = v.by_engine[e];
            return c ? `<div><dt>${ENGINE[e]}</dt><dd>${pct(c)}</dd><small>${c.count} of ${c.of}</small></div>` : "";
          })
          .join("")}
        <div><dt>Linked your website</dt><dd>${pct(v.citation)}</dd><small>${v.citation.count} of ${v.citation.of} answers</small></div>
        <div><dt>Position when named</dt><dd>${v.average_rank ? `#${v.average_rank.toFixed(1)}` : "–"}</dd><small>average</small></div>
        <div><dt>Share of names</dt><dd>${pct(v.share_of_voice)}</dd><small>of all places named</small></div>
      </dl>
    </section>

    ${d.simulation ? beforeAfter(d) : ""}

    <section id="rank">
      <header class="sh"><h2 class="serif">Where you rank</h2><p>How often AI names each place nearby, out of ${v.mention.of} answers.</p></header>
      <div class="ladder">
        ${d.ladder
          .slice(0, 8)
          .map(
            (l, i) => `<div class="rung ${l.is_target ? "me" : ""}">
          <span class="pos">${i + 1}</span><span class="nm">${esc(l.name)}${l.is_target ? " <em>you</em>" : ""}</span>
          <span class="bar"><i style="width:${Math.max(2, (l.rate ?? 0) * 100)}%"></i></span><span class="val">${l.count}</span></div>`,
          )
          .join("")}
        ${d.ladder.slice(0, 8).some((l) => l.is_target) ? "" : (() => {
          const meRow = d.ladder.find((l) => l.is_target)!;
          return `<div class="rung me"><span class="pos">–</span><span class="nm">${esc(meRow.name)} <em>you</em></span><span class="bar"><i style="width:${Math.max(2, (meRow.rate ?? 0) * 100)}%"></i></span><span class="val">${meRow.count}</span></div>`;
        })()}
      </div>
      <div class="intents">
        ${d.by_intent.map((i) => `<div class="intent ${i.count === 0 ? "zero" : ""}"><span>${esc(cap(i.label))}</span><b>${i.count} of ${i.of}</b></div>`).join("")}
      </div>
    </section>

    <section id="why">
      <header class="sh"><h2 class="serif">Why others get recommended</h2><p>What we found in the answers, and the pages AI read to write them.</p></header>
      <div class="insights">${d.insights.map(insightCard).join("") || `<p class="muted">Nothing stands out: AI recommends you as often as anyone nearby.</p>`}</div>
    </section>

    <section id="says">
      <header class="sh"><h2 class="serif">What AI says</h2><p>Real answers, word for word, with the sources they came from.</p></header>
      <div class="says">
        <div class="qs" role="tablist">${d.answers.map((a, i) => `<button role="tab" class="q ${i === 0 ? "on" : ""}" data-i="${i}"><span class="eng">${ENGINE[a.engine]}</span>${esc(a.prompt)}${a.named_target ? `<span class="pill">named you</span>` : ""}</button>`).join("")}</div>
        <article class="answer" id="answer"></article>
      </div>
    </section>

    ${d.facts || d.accuracy ? factsSection(d) : ""}
    ${d.fixes ? fixesSection(d.fixes) : ""}
    ${trySection(d)}

    <footer class="foot">
      ${d.source === "sample" ? "Sample data, made up for illustration." : `Checked ${new Date(d.generated_at).toLocaleString()}.`}
      Predicted numbers come from our simulator, which reads the same pages AI cites; real results follow once Google and ChatGPT re-read your pages.
      <button class="link" id="again">Check another business</button>
    </footer>
  </main>`;

  const others = d.ladder.filter((l) => !l.is_target).map((l) => l.name);
  const showAnswer = (a: AnswerView | undefined) => {
    const el = document.getElementById("answer")!;
    if (!a) {
      el.innerHTML = `<p class="muted">No answers to show.</p>`;
      return;
    }
    el.innerHTML = `
      <p class="eyebrow">${ENGINE[a.engine]} answered “${esc(a.prompt)}”</p>
      <div class="md">${renderMarkdown(a.text, { you: [me], others })}</div>
      ${a.citations.length ? `<p class="eyebrow">Sources it used</p><div class="chips">${a.citations
        .slice(0, 8)
        .map((c) => `<a class="chip" href="${esc(c.url)}" target="_blank" rel="noopener" title="${esc(c.snippet ?? c.title ?? "")}">${esc(host(c.url))}</a>`)
        .join("")}</div>` : ""}
      ${a.citations.find((c) => c.snippet) ? `<blockquote>“${esc(a.citations.find((c) => c.snippet)!.snippet!)}”<cite>${esc(host(a.citations.find((c) => c.snippet)!.url))}</cite></blockquote>` : ""}`;
  };
  showAnswer(d.answers[0]);
  document.querySelectorAll<HTMLButtonElement>(".q").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll(".q.on").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      showAnswer(d.answers[Number(b.dataset.i)]);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) =>
    b.addEventListener("click", async () => {
      await navigator.clipboard.writeText(b.dataset.copy!);
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = "Copy text"), 1500);
    }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-confirm]").forEach((b) =>
    b.addEventListener("click", () => {
      const row = b.closest(".fact")!;
      row.classList.add("confirmed");
      row.querySelector(".fact-actions")!.innerHTML = `<span class="ok">Confirmed</span>`;
    }),
  );
  wireTry(d);
  document.getElementById("again")?.addEventListener("click", () => renderStart());
  document.getElementById("restart")?.addEventListener("click", () => renderStart());
  window.scrollTo({ top: 0 });
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s: string) => (/^AI\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

function beforeAfter(d: DashboardData): string {
  const s = d.simulation!;
  const fix = d.fixes?.find((f) => f.id === s.fix_id);
  return `<section class="ba">
    <h2 class="serif">${fix ? esc(fix.title) : "With the top fix"}: <span class="acc">${s.lift_points >= 0 ? "+" : ""}${s.lift_points} points</span></h2>
    <div class="ba-panels">
      <div class="panel"><span>Today, on these questions</span><b>${s.before.count} <small>of ${s.before.of}</small></b><em>searches name you</em></div>
      <div class="arrow" aria-hidden="true">→</div>
      <div class="panel after"><span>After the fix <i>predicted</i></span><b>${s.after.count} <small>of ${s.after.of}</small></b><em>searches name you</em></div>
    </div>
    <p class="fine">Predicted on ${s.held_out_prompts} questions the fix wasn't tuned on, likely range ${s.range[0] >= 0 ? "+" : ""}${s.range[0]} to +${s.range[1]} points.${s.real ? "" : " Not yet a clear win: the range includes no change."}</p>
  </section>`;
}

function insightCard(i: Insight): string {
  const icon: Record<Insight["kind"], string> = { never_named: "◌", top_rival: "↗", cited_lists: "❝", own_site: "⌂", engine_gap: "⇄" };
  return `<article class="insight">
    <span class="ic">${icon[i.kind]}</span>
    <h3>${esc(i.title)}</h3>
    <p>${esc(i.why)}</p>
    ${i.evidence?.length ? `<ul class="ev">${i.evidence
      .slice(0, 3)
      .map((e) => `<li>${e.quote ? `“${esc(e.quote.length > 160 ? `${e.quote.slice(0, 157)}…` : e.quote)}” ` : ""}<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title ?? host(e.url))}</a></li>`)
      .join("")}</ul>` : ""}
    ${i.action ? `<a class="next" href="#fixes">${esc(i.action)} →</a>` : ""}
  </article>`;
}

function factsSection(d: DashboardData): string {
  const a = d.accuracy;
  const wrong = a?.items.filter((i) => i.label !== "correct") ?? [];
  return `<section id="facts">
    <header class="sh"><h2 class="serif">Your facts</h2><p>${a ? `AI gets <b>${a.correct} of ${a.measured}</b> facts right about you. Confirm the rest so we can fix what it gets wrong.` : "Confirm these so we can check what AI tells customers."}</p></header>
    <div class="facts-grid">
      ${d.facts ? `<div class="fact-card">${d.facts
        .map(
          (f) => `<div class="fact ${f.disagree ? "warn" : ""}">
        <div><span class="k">${esc(f.label)}</span><span class="v">${esc(f.value)}</span>
        ${f.disagree ? `<span class="dis">Sources disagree: ${f.sources.map((s) => `${esc(s.source)} says ${esc(s.value)}`).join(" · ")}</span>` : ""}</div>
        <div class="fact-actions">${f.disagree ? `<button class="btn small" data-confirm>Confirm</button><button class="btn small ghost">Correct</button>` : `<button class="btn small ghost" data-confirm>Looks right</button>`}</div>
      </div>`,
        )
        .join("")}</div>` : ""}
      ${wrong.length ? `<div class="wrongs">${wrong
        .map(
          (w) => `<article class="wrong">
        <span class="tag ${w.label}">${esc(w.label_text)}</span>
        <p>AI says <b>${w.said ? esc(w.said) : "it isn't sure"}</b>${w.said ? `, but it's <b>${esc(w.truth)}</b>` : ` (it's <b>${esc(w.truth)}</b>)`}.</p>
        ${w.evidence ? `<blockquote>“${esc(w.evidence.paragraph)}”<cite>${esc(host(w.evidence.url))}</cite></blockquote>` : ""}
      </article>`,
        )
        .join("")}</div>` : ""}
    </div>
  </section>`;
}

function fixesSection(fixes: FixView[]): string {
  return `<section id="fixes">
    <header class="sh"><h2 class="serif">Your next steps</h2><p>Each fix was tested in our simulator before we suggest it. Nothing is published until you do it.</p></header>
    <div class="fixes">${fixes
      .map(
        (f, i) => `<article class="fix ${f.what_if ? "whatif" : ""}">
      <div class="fix-top"><span class="n">${i + 1}</span>${f.lift_points !== undefined ? `<span class="lift ${f.real ? "real" : ""}">${f.lift_points >= 0 ? "+" : ""}${f.lift_points} pts <small>predicted</small></span>` : f.what_if ? `<span class="lift">What-if</span>` : ""}</div>
      <h3>${esc(f.title)}</h3>
      <p>${esc(f.why)}</p>
      <p class="where">Where: ${esc(f.where)}</p>
      <div class="paste"><p>${esc(f.text)}</p><button class="btn small ghost" data-copy="${esc(f.text)}">Copy text</button></div>
      ${f.range ? `<p class="fine">Likely range ${f.range[0] >= 0 ? "+" : ""}${f.range[0]} to +${f.range[1]} points${f.real ? "" : "; might not help"}.</p>` : ""}
    </article>`,
      )
      .join("")}</div>
  </section>`;
}

function trySection(d: DashboardData): string {
  const opts = (d.fixes ?? []).filter((f) => f.lift_points !== undefined && !f.what_if);
  return `<section id="try" class="try">
    <header class="sh"><h2 class="serif">Try a change</h2><p>Pick a fix, or write your own, and see how often AI would name you. Predicted, before anything goes live.</p></header>
    <div class="try-grid">
      <div class="try-big">
        <span class="eyebrow">Predicted</span>
        <div class="big" id="try-num">${d.visibility.mention.count}<small> of ${d.visibility.mention.of}</small></div>
        <p id="try-line">searches would name you, as today.</p>
      </div>
      <div class="try-controls">
        ${opts.map((f) => `<label class="opt"><input type="radio" name="try" value="${esc(f.id)}"/><span>${esc(f.title)}</span><b>${f.lift_points! >= 0 ? "+" : ""}${f.lift_points}</b></label>`).join("")}
        <label class="opt"><input type="radio" name="try" value="none" checked/><span>No change</span><b>0</b></label>
        <label class="field own"><span>Or write your own change</span><textarea id="own" rows="3" placeholder="e.g. Add to the website: “Kitchen open until midnight on Fridays and Saturdays.”"></textarea></label>
        <button class="btn" id="own-go">Test my change</button>
        <p class="fine" id="own-msg"></p>
      </div>
    </div>
  </section>`;
}

function wireTry(d: DashboardData) {
  const num = document.getElementById("try-num")!;
  const line = document.getElementById("try-line")!;
  const base = d.visibility.mention;
  document.querySelectorAll<HTMLInputElement>('input[name="try"]').forEach((r) =>
    r.addEventListener("change", () => {
      const f = d.fixes?.find((x) => x.id === r.value);
      if (!f || f.lift_points === undefined) {
        num.innerHTML = `${base.count}<small> of ${base.of}</small>`;
        line.textContent = "searches would name you, as today.";
        return;
      }
      const after = Math.max(0, Math.min(base.of, Math.round(base.count + (f.lift_points / 100) * base.of)));
      num.innerHTML = `${after}<small> of ${base.of}</small>`;
      line.textContent = `searches would name you with “${f.title.toLowerCase()}” (${f.lift_points >= 0 ? "+" : ""}${f.lift_points} points, range ${f.range?.[0]} to ${f.range?.[1]}).`;
      num.animate([{ transform: "scale(1.04)" }, { transform: "scale(1)" }], { duration: 250 });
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

// ---------------------------------------------------------------------------

const params = new URLSearchParams(location.search);
if (params.has("sample")) {
  getSample().then(renderDashboard, (e) => renderStart(String(e)));
} else {
  renderStart();
}

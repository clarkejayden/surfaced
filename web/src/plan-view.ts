/**
 * "Your plan": the dashboard leads with what to do and what it's predicted to
 * get you, instead of stats. Fed by /api/plan (2b's fix tournament run through
 * 2a's simulator). Every number here is a prediction from frozen pages, and the
 * copy says so; the audit stats move below as "Where you stand".
 */
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import type { Plan, PlanProgress } from "../../src/plan/plan.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getPlan, startPlan } from "./api.js";
import { esc } from "./md.js";
import { progressTo, reveal, tactile } from "./motion.js";

type Icon = (name: string, cls?: string) => string;
type Fix = Plan["fixes"][number];

export interface PlanVerdict {
  /** proven: clears the bar and the control; promising: points up but not proven; unclear: no usable signal. */
  tone: "proven" | "promising" | "unclear";
  /** One sentence for the top of the dashboard, about the outcome, not the method. */
  headline: string;
}

/**
 * How confidently the dashboard states the winning fix's result.
 *
 * Inputs: plan.verdict (2b's rule: ≥10-point held-out lift AND the footer
 * control moved < 10 points with a range spanning zero), plan.heldout
 * (before/after counts, lift_points, range95) and plan.control.
 */
export function planVerdict(plan: Plan): PlanVerdict {
  const top = plan.fixes[0];
  const h = plan.heldout;
  const lift = h?.lift_points ?? null;
  if (!top || !h || lift === null || h.before.rate === null || h.after.rate === null) {
    return {
      tone: "unclear",
      headline: top
        ? `We couldn't measure a clear effect yet. Start with <b>${esc(top.title)}</b>, our best guess.`
        : "We couldn't find a change we're confident in yet.",
    };
  }
  const name = `<b>${esc(top.title)}</b>`;
  const from = Math.round(h.before.rate * 100);
  const to = Math.round(h.after.rate * 100);
  if (plan.verdict?.real) {
    return { tone: "proven", headline: `Make the change ${name} and AI is predicted to name you in ${to}% of answers, up from ${from}%.` };
  }
  if (lift > 0) {
    return {
      tone: "promising",
      headline: `Your best change is ${name}: predicted ${pts(lift)} pts (${from}% → ${to}%), not yet enough to call it proven.`,
    };
  }
  return { tone: "unclear", headline: `None of the changes we tested clearly helped yet. ${name} came closest.` };
}


const pts = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n))}`;
const doneKey = (plan: Plan, f: Fix) => `surfaced:done:${plan.business_id}:${f.id}`;

function fixCard(plan: Plan, f: Fix, i: number, icon: Icon): string {
  const h = plan.heldout;
  const winner = f.measured_on === "held_out";
  const done = localStorage.getItem(doneKey(plan, f)) === "1";
  const effect =
    f.lift_points === undefined
      ? `<span class="pc-eff muted">Not measured</span>`
      : `<span class="pc-eff ${f.lift_points > 0 ? "up" : ""}"><b class="num">${pts(f.lift_points)}</b> pts predicted</span>`;
  return `<article class="plan-card ${winner ? "lead" : ""} ${done ? "done" : ""}" data-fix="${esc(f.id)}">
    <header class="pc-h">
      <span class="pc-n num">${i + 1}</span>
      <div class="pc-t"><h3>${esc(f.title)}</h3><p>${esc(f.where)}</p></div>
      ${effect}
    </header>
    ${winner && h ? `<div class="fd-ba pc-ba">
      <div><span>Today</span><b class="num">${h.before.count}</b><small>of ${h.before.of} answers</small></div>
      <span class="fd-arrow">${icon("arrow", "ic sm")}</span>
      <div class="after"><span>After this change</span><b class="num">${h.after.count}</b><small>of ${h.after.of} · predicted</small></div>
    </div>` : ""}
    <p class="pc-why">${esc(f.why)}</p>
    <p class="fine">${winner ? "Measured on questions it wasn't picked on" : "Early read from the questions used to pick the best fix"}${f.range ? ` · likely ${pts(f.range[0])} to ${pts(f.range[1])} pts` : ""}${f.removed_claims ? ` · we removed ${f.removed_claims} claim${f.removed_claims > 1 ? "s" : ""} we couldn't verify` : ""}</p>
    <details class="pc-text"><summary>See the exact text to paste</summary><div class="paste"><p>${esc(f.text)}</p></div></details>
    <div class="pc-act">
      <button class="sm-btn dark" data-copy="${esc(f.id)}">${icon("copy", "ic xs")} Copy text</button>
      <button class="sm-btn" data-done="${esc(f.id)}">${done ? `${icon("check", "ic xs")} Done` : "Mark as done"}</button>
    </div>
  </article>`;
}

function proof(plan: Plan, me: string): string {
  const c = plan.control;
  if (!plan.examples.length && !c) return "";
  const names = (list: string[]) =>
    list.length ? list.map((n) => `<span class="place ${n === plan.business_id ? "me" : ""}">${esc(n === plan.business_id ? me : n.replace(/_/g, " "))}</span>`).join("") : `<span class="muted">No one</span>`;
  const side = (label: string, s: Plan["examples"][number]["before"]) =>
    `<div class="pf-side ${s.named_target ? "yes" : ""}"><span class="pf-k">${label} · ${s.named_target ? `<span class="pill yes">Names you</span>` : `<span class="pill no">Doesn't</span>`}</span><div class="places">${names(s.named)}</div></div>`;
  return `<section class="block" id="proof">
    <header class="block-h"><div><h2>Why we expect this to work</h2><p>The same customer question, answered from the same pages in the same order. Only your website text changed.</p></div></header>
    <div class="list">${plan.examples
      .map((e) => `<div class="li pf"><p class="pf-q">“${esc(e.prompt)}”</p><div class="pf-row">${side("Today", e.before)}${side("With the fix", e.after)}</div></div>`)
      .join("")}</div>
    ${c && c.lift_points !== null ? `<p class="fine pf-ctl">Noise check: a meaningless edit (one footer line) moved the result ${pts(c.lift_points)} pts, so the change above is the fix, not chance.</p>` : ""}
  </section>`;
}

/** What the dashboard changes once a plan is on screen (React owns those parts). */
export type OnPlan = (v: PlanVerdict) => void;

function render(slot: HTMLElement, d: DashboardData, plan: Plan, icon: Icon, onPlan: OnPlan) {
  const v = planVerdict(plan);
  onPlan(v);
  slot.innerHTML = `<section class="block plan" id="plan">
      <header class="block-h"><div><h2>Your plan</h2><p>Changes to make this week, best first. Each was tested in our simulator before we suggested it.</p></div>
      <span class="pill ${v.tone === "proven" ? "yes" : ""}">${v.tone === "proven" ? "Tested" : v.tone === "promising" ? "Promising" : "Needs more data"}</span></header>
      ${plan.unverified.length ? `<p class="plan-warn">${icon("alert", "ic xs")} Before you publish, confirm: ${plan.unverified.map(esc).join(", ")}.</p>` : ""}
      <div class="plan-list">${plan.fixes.map((f, i) => fixCard(plan, f, i, icon)).join("")}</div>
    </section>
    ${proof(plan, d.business.name)}`;

  slot.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) =>
    b.addEventListener("click", async () => {
      const f = plan.fixes.find((x) => x.id === b.dataset.copy)!;
      await navigator.clipboard.writeText(f.text).catch(() => undefined);
      b.textContent = "Copied";
    }),
  );
  slot.querySelectorAll<HTMLButtonElement>("[data-done]").forEach((b) =>
    b.addEventListener("click", () => {
      const f = plan.fixes.find((x) => x.id === b.dataset.done)!;
      const card = b.closest(".plan-card")!;
      const done = !card.classList.contains("done");
      localStorage.setItem(doneKey(plan, f), done ? "1" : "0");
      card.classList.toggle("done", done);
      b.innerHTML = done ? `${icon("check", "ic xs")} Done` : "Mark as done";
    }),
  );
  reveal(".plan, #proof");
  tactile(".plan-card .sm-btn");
}

/** Offer to run the simulator when a business has frozen sources but no saved plan. */
function offer(slot: HTMLElement, d: DashboardData, icon: Icon, onPlan: OnPlan) {
  slot.innerHTML = `<section class="block plan" id="plan">
    <div class="plan-offer">
      <div><h2>Find your best fix</h2><p>We'll write changes for your website, check them against your facts, and test each one in our simulator. About three minutes.</p></div>
      <button class="sm-btn dark" id="plan-go">${icon("spark", "ic xs")} Find my best fix</button>
    </div>
    <div class="pbar" hidden><i id="plan-bar"></i></div><p class="fine" id="plan-status"></p>
  </section>`;
  const go = document.getElementById("plan-go") as HTMLButtonElement;
  go.addEventListener("click", async () => {
    go.disabled = true;
    const bar = document.getElementById("plan-bar")!;
    const status = document.getElementById("plan-status")!;
    bar.parentElement!.hidden = false;
    progressTo(bar, 3);
    try {
      const { run_id } = await startPlan(d.business.id);
      const plan = await followRun<Plan>(run_id, (ev: ProgressEvent) => {
        const p = ev.data as PlanProgress | undefined;
        if (p?.total) progressTo(bar, (p.phase === "rewrite" ? 0 : 10) + (p.done / p.total) * (p.phase === "rewrite" ? 10 : 88));
        status.textContent = ev.message;
      });
      render(slot, d, plan, icon, onPlan);
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : String(err);
      go.disabled = false;
    }
  });
}

/**
 * Fill the plan slot (an element React leaves to us) once the dashboard is on
 * screen. Sample data has no plan. onPlan hands the verdict back so the
 * dashboard can lead with it and drop the sections the plan replaces.
 */
export async function mountPlan(slot: HTMLElement, d: DashboardData, icon: Icon, onPlan: OnPlan): Promise<void> {
  if (d.source === "sample") return;
  const { available, plan } = await getPlan(d.business.id).catch(() => ({ available: false, plan: undefined }));
  if (plan) render(slot, d, plan, icon, onPlan);
  else if (available) offer(slot, d, icon, onPlan);
}

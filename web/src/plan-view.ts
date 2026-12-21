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
import { calibration, type Calibration, coverage, displayName, helpingFixes, proofStory, winningExamples } from "../../src/plan/honesty.js";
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
 * The plan's opening sentence, owner first: what real AI says today, then what
 * the best change is expected to do. Simulated numbers are quoted only when the
 * simulator's baseline is close to the real audit (honesty.ts); otherwise the
 * fix is an early signal, checked on real AI before we promise a number.
 */
export function planVerdict(plan: Plan, d: DashboardData): PlanVerdict {
  const today = coverage(d);
  const now = `Today AI names you for <b class="num">${today.inQuestions} of ${today.questions}</b> questions guests ask.`;
  const top = helpingFixes(plan.fixes)[0];
  if (!top) return { tone: "unclear", headline: `${now} We haven't found a change that helps yet.` };
  const name = `<b>${esc(top.title)}</b>`;
  const cal = calibration(plan.heldout?.before.rate, d.visibility.mention.rate);
  if (cal?.calibrated && top.lift_points !== undefined) {
    // The lift is in points of answer share, so predict answers, on the same scale as the ring.
    const expect = Math.min(today.answers, Math.round(today.named + (top.lift_points / 100) * today.answers));
    return {
      tone: plan.verdict?.real ? "proven" : "promising",
      headline: `${now} With your homepage included, the simulator predicts <b class="num">${expect} of ${today.answers}</b> answers naming you after ${name} (today ${today.named}).`,
    };
  }
  return { tone: "promising", headline: `${now} With your homepage included, ${name} helped in simulation. A real check will measure the effect.` };
}

const pts = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n))}`;
const doneKey = (plan: Plan, f: Fix) => `surfaced:done:${plan.business_id}:${f.id}`;

function fixCard(plan: Plan, f: Fix, i: number, icon: Icon, cal: Calibration | null): string {
  const h = cal?.calibrated ? plan.heldout : null;
  const winner = f.measured_on === "held_out";
  const done = localStorage.getItem(doneKey(plan, f)) === "1";
  const effect =
    f.lift_points === undefined
      ? `<span class="pc-eff muted">Not measured</span>`
      : cal?.calibrated
        ? `<span class="pc-eff ${f.lift_points > 0 ? "up" : ""}"><b class="num">${pts(f.lift_points)}</b> pts predicted</span>`
        : `<span class="pc-eff up">Helped in our simulator</span>`;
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
  const wins = winningExamples(plan.examples);
  const top = helpingFixes(plan.fixes)[0];
  if (!wins.length || !top) return "";
  const names = (list: string[]) =>
    list.map((n) => `<span class="place ${n === plan.business_id ? "me" : ""}">${esc(n === plan.business_id ? me : displayName(n))}</span>`).join("");
  const c = plan.control;
  // A meaningless edit that moves the result as much as the fix means the fix could be chance.
  const noisy = c?.lift_points != null && top.lift_points !== undefined && Math.abs(c.lift_points) >= top.lift_points;
  return `<section class="block" id="proof">
    <header class="block-h"><div><h2>Why we expect this to work</h2><p>The same guest question, answered from the same pages. Only your website text changed.</p></div></header>
    <div class="list">${wins
      .map((e) => `<div class="li pf"><p class="pf-story">${esc(proofStory(e, top.title, plan.business_id))}</p><div class="pf-after"><span class="pf-k">AI's picks with the change</span><div class="places">${names(e.after.named)}</div></div></div>`)
      .join("")}</div>
    ${c && c.lift_points !== null
      ? `<p class="fine pf-ctl">Noise check: a meaningless edit (one footer line) moved the result ${pts(c.lift_points)} pts${noisy ? ", as much as the change itself, so this could be chance. We'll confirm on real AI." : ", less than the change itself."}</p>`
      : ""}
  </section>`;
}

/** What the dashboard changes once a plan is on screen (React owns those parts). */
export type OnPlan = (v: PlanVerdict) => void;

function render(slot: HTMLElement, d: DashboardData, plan: Plan, icon: Icon, onPlan: OnPlan) {
  const v = planVerdict(plan, d);
  onPlan(v);
  const helping = helpingFixes(plan.fixes);
  const cal = calibration(plan.heldout?.before.rate, d.visibility.mention.rate);
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  const pill = v.tone === "proven" ? "Tested" : v.tone === "promising" ? (cal?.calibrated ? "Promising" : "Early signal") : "Testing";
  const calNote =
    cal && !cal.calibrated
      ? `<p class="plan-warn">${icon("alert", "ic xs")} Our simulator isn't tuned to ${esc(d.business.name)} yet: it names you in ${pct(cal.simulated)} of answers, real Google AI Mode in ${pct(cal.real)}. Treat these as early signals; we measure the real effect after you make a change.</p>`
      : "";
  slot.innerHTML = helping.length
    ? `<section class="block plan" id="plan">
      <header class="block-h"><div><h2>Your plan</h2><p>Changes tested with your homepage included, best first. Make one, then re-check on real AI to see what it did.</p></div>
      <span class="pill ${v.tone === "proven" ? "yes" : ""}">${pill}</span></header>
      ${calNote}
      ${plan.unverified.length ? `<p class="plan-warn">${icon("alert", "ic xs")} Before you publish, confirm: ${plan.unverified.map(esc).join(", ")}.</p>` : ""}
      <div class="plan-list">${helping.map((f, i) => fixCard(plan, f, i, icon, cal)).join("")}</div>
    </section>
    ${proof(plan, d.business.name)}`
    : `<section class="block plan" id="plan">
      <header class="block-h"><div><h2>Your plan</h2><p>We haven't found a change that helps yet. Here's what we're testing next.</p></div>
      <span class="pill">${pill}</span></header>
      ${calNote}
      <div class="list">${plan.fixes
        .map((f) => `<div class="li reason"><span class="r-ic">${icon("spark", "ic sm")}</span><div><p class="r-t">${esc(f.title)}</p><p class="r-w">${esc(f.why)}</p></div></div>`)
        .join("")}</div>
    </section>`;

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
      <div><h2>Find your best fix</h2><p>We'll write changes for your website, check them against your facts, and test each one with your homepage included. About three minutes.</p></div>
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

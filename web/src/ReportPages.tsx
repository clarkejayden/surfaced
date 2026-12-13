/**
 * The report as one full-screen page per thing it's trying to do (overview,
 * fix it, did it work, where you stand, what AI says, who gets picked, why,
 * your facts). Pages scroll freely (no snapping: it fought long and growing
 * pages); each rises in the first time it's on screen, ends with a Next button,
 * and dots on the right show where you are and jump between pages.
 */
import { type ReactNode, useEffect, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { type Billing, getBilling, startCheckout } from "./api.js";

export interface PageDef {
  id: string;
  label: string;
}

/** One page of the report: fills the screen, says which page it is, and ends with a way on to the next. */
export function Page({ id, pages, eyebrow, children }: { id: string; pages: PageDef[]; eyebrow: string; children: ReactNode }) {
  const i = pages.findIndex((p) => p.id === id);
  const next = pages[i + 1];
  return (
    <section className="rp-page" id={id} aria-label={eyebrow}>
      <p className="rp-eyebrow">
        <span className="num">
          {i + 1} / {pages.length}
        </span>{" "}
        {eyebrow}
      </p>
      {children}
      {next && (
        <button type="button" className="rp-next" onClick={() => document.getElementById(next.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          <span>Next</span> {next.label} <span aria-hidden="true">↓</span>
        </button>
      )}
    </section>
  );
}

/** Dots on the right: the page on screen, and a jump to any other. rp-snap marks the report as open (arrival motion, scroll padding). */
export function PageDots({ pages }: { pages: PageDef[] }) {
  const [on, setOn] = useState(pages[0]?.id);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("rp-snap");
    const seen = new IntersectionObserver(
      (entries) => {
        // Each page plays its entrance once, the first time it's on screen.
        for (const e of entries) if (e.isIntersecting && e.intersectionRatio >= 0.25) e.target.classList.add("rp-in");
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (top) setOn(top.target.id);
      },
      { threshold: [0.25, 0.5, 0.75] },
    );
    for (const p of pages) {
      const el = document.getElementById(p.id);
      if (el) seen.observe(el);
    }
    return () => {
      root.classList.remove("rp-snap");
      seen.disconnect();
    };
  }, [pages]);
  return (
    <nav className="rp-dots" aria-label="Report pages">
      {pages.map((p) => (
        <a key={p.id} href={`#${p.id}`} className={on === p.id ? "on" : undefined} aria-current={on === p.id ? "true" : undefined}>
          <span>{p.label}</span>
        </a>
      ))}
    </nav>
  );
}

/** How fixing works, in three steps, so the tools below make sense. */
export function FixSteps() {
  return (
    <ol className="rp-steps">
      <li>
        <b>Pick a change</b>
        <span>We write changes for your homepage from your confirmed facts, or write your own.</span>
      </li>
      <li>
        <b>Test it</b>
        <span>Our simulator reads your homepage with and without the change and asks AI the same questions. You see what it would move, before anything goes live.</span>
      </li>
      <li>
        <b>Apply it</b>
        <span>Copy the text into your site yourself (free), or let Surfaced publish it for you with one click (Ascend).</span>
      </li>
    </ol>
  );
}

/**
 * Ascend, the paid tier, made obvious where it matters: what it adds, the price,
 * and one button. Hidden when payments aren't set up; a thank-you when it's on.
 */
export function AscendCard({ d }: { d: DashboardData }) {
  const [b, setB] = useState<Billing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (d.source === "sample") return;
    let stop = false;
    // Back from Whop (?pro=<business>): the payment webhook can land a few seconds after the
    // redirect, so look again every 2s for up to 20s instead of showing "Upgrade" to someone who just paid.
    const justPaid = new URLSearchParams(location.search).get("pro") === d.business.id;
    const check = async (tries: number) => {
      const got = await getBilling(d.business.id);
      if (stop) return;
      setB(got);
      if (justPaid && got?.billing && !got.pro && tries > 0) {
        setConfirming(true);
        window.setTimeout(() => void check(tries - 1), 2000);
      } else setConfirming(false);
    };
    void check(10);
    return () => {
      stop = true;
    };
  }, [d.business.id, d.source]);
  if (!b?.billing) return null;
  if (confirming)
    return (
      <div className="rp-ascend">
        <div>
          <b>Confirming your payment…</b>
          <span>Whop is telling us about your Ascend subscription. This takes a few seconds.</span>
        </div>
      </div>
    );
  if (b.pro)
    return (
      <div className="rp-ascend on">
        <b>Ascend is on</b>
        <span>
          Apply publishes a change to your site for you{b.pro_until ? `, until ${new Date(b.pro_until).toLocaleDateString([], { month: "short", day: "numeric" })}` : ""}.
        </span>
      </div>
    );
  return (
    <div className="rp-ascend">
      <div>
        <b>Let Surfaced make the change for you</b>
        <span>Ascend publishes the changes that test well to your site in one click, undoes them in one click, and re-checks real AI after Google reads them.</span>
      </div>
      <button
        className="sm-btn dark"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await startCheckout(d.business.id, d.business.name);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening checkout…" : `Upgrade to Ascend · $${b.price}/month`}
      </button>
      {error && <p className="plan-warn">{error}</p>}
    </div>
  );
}

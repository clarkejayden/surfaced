/**
 * "Why didn't it improve?": the diagnosis agent (src/pipeline/diagnose.ts) on
 * screen. It runs by itself after a re-check that showed no gain, or when the
 * owner asks from "Why others get picked". It shows the agent's steps while it
 * reads, then: a two-sentence summary, every source AI leaned on sorted into
 * yours / within reach / out of your hands, what can't be fixed (plainly), the
 * steps worth taking, and where you're closest to winning.
 */
import { useEffect, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import type { Diagnosis, SourceKind } from "../../src/pipeline/diagnose.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun } from "./api.js";

const KIND: Record<SourceKind, { label: string; blurb: string }> = {
  yours: { label: "Yours to change", blurb: "Your own site, listing and social pages." },
  reachable: { label: "Within reach", blurb: "Guides, review and listing sites: pitch them, claim the listing, earn reviews." },
  out_of_reach: { label: "Out of your hands", blurb: "Other businesses' sites, news pieces and forums. Nobody can change these." },
};

async function startDiagnosis(d: DashboardData, recheck?: { before: number; after: number; questions: number }): Promise<string> {
  const r = await fetch("/api/diagnose", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      business: { name: d.business.name, website: d.business.website, domains: [] },
      area: d.area,
      answers: d.answers.map((a) => ({ prompt_id: a.prompt_id, prompt: a.prompt, named_target: a.named_target, named: a.named, citations: a.citations.map((c) => ({ url: c.url, title: c.title })) })),
      recheck,
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body.run_id;
}

export function WhyNoChange({ d, recheck, auto = false }: { d: DashboardData; recheck?: { before: number; after: number; questions: number }; auto?: boolean }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "running"; step: string } | { kind: "done"; dx: Diagnosis } | { kind: "error"; message: string }>({ kind: "idle" });

  const run = async () => {
    setState({ kind: "running", step: "Looking at the questions AI still leaves you out of…" });
    try {
      const id = await startDiagnosis(d, recheck);
      const dx = await followRun<Diagnosis>(id, (e: ProgressEvent) => e.message && e.step !== "done" && setState({ kind: "running", step: e.message }));
      setState({ kind: "done", dx });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    if (auto && d.source !== "sample") void run();
    // One diagnosis per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="why">
      <header className="why-h">
        <div>
          <h3>{recheck ? "Why didn't it improve?" : "Ask the agent why"}</h3>
          <p className="fine">
            {recheck
              ? "Our agent reads the pages AI leaned on for the questions you're still missing, and sorts what you can change from what you can't."
              : "Our agent reads the pages AI leaned on when it left you out, and sorts what you can change from what you can't."}
          </p>
        </div>
        {(state.kind === "idle" || state.kind === "error") && (
          <button className="sm-btn dark" onClick={() => void run()}>
            {state.kind === "error" ? "Try again" : "Find out why"}
          </button>
        )}
      </header>

      {state.kind === "running" && (
        <p className="why-step">
          <span className="fj-pulse" aria-hidden="true" /> {state.step}
        </p>
      )}
      {state.kind === "error" && <p className="plan-warn">{state.message}</p>}
      {state.kind === "done" && <Report dx={state.dx} />}
    </div>
  );
}

function Report({ dx }: { dx: Diagnosis }) {
  // Every site once, with how many questions it came up for (a site cited twice in one answer counts once).
  const bySource = new Map<string, { domain: string; url: string; kind: SourceKind; mentions_you: boolean | null; note: string; questions: number }>();
  for (const q of dx.questions) {
    const seen = new Set<string>();
    for (const s of q.sources) {
      if (seen.has(s.domain)) continue;
      seen.add(s.domain);
      const was = bySource.get(s.domain);
      bySource.set(s.domain, was ? { ...was, questions: was.questions + 1, note: was.note || s.note } : { ...s, questions: 1 });
    }
  }
  const sources = [...bySource.values()].sort((a, b) => b.questions - a.questions);

  return (
    <div className="why-r">
      <p className="why-sum">{dx.summary}</p>

      <div className="why-cols">
        {(["yours", "reachable", "out_of_reach"] as const).map((k) => {
          const list = sources.filter((s) => s.kind === k);
          return (
            <section key={k} className={`why-col ${k}`}>
              <h4>
                {KIND[k].label} <span className="num">{list.length}</span>
              </h4>
              <p className="fine">{KIND[k].blurb}</p>
              <ul>
                {list.slice(0, 6).map((s) => (
                  <li key={s.domain}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.domain}
                    </a>
                    <small>
                      {s.questions} question{s.questions === 1 ? "" : "s"}
                      {s.mentions_you === true ? " · mentions you" : s.mentions_you === false ? " · doesn't mention you" : ""}
                    </small>
                    {s.note && <span>{s.note}</span>}
                  </li>
                ))}
                {!list.length && <li className="none">None</li>}
              </ul>
            </section>
          );
        })}
      </div>

      {dx.cant_fix.length > 0 && (
        <div className="why-cant">
          <h4>What can't be fixed</h4>
          <ul>
            {dx.cant_fix.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      {dx.actions.length > 0 && (
        <div className="why-do">
          <h4>What to do instead</h4>
          <ol>
            {dx.actions.map((a) => (
              <li key={a.action}>
                <b>{a.action}</b>
                <span>
                  {a.where} · {a.why}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {dx.closest.length > 0 && (
        <p className="fine">
          Closest to winning: {dx.closest.map((q) => `“${q}”`).join(", ")}.
        </p>
      )}
      {dx.by === "rules" && <p className="fine">A quick read from the sources alone; our agent wasn't available for a closer look.</p>}
    </div>
  );
}

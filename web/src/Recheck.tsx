/**
 * "Re-check on real AI": after the owner makes a change, ask real Google AI
 * Mode the same questions again (fresh answers, not the cache) and show what
 * was measured, question by question. Not the simulator: the before is the
 * report on screen, the after is what real AI says now.
 */
import { useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { compareChecks, type Recheck as RecheckResult } from "../../src/pipeline/recheck.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, startRun } from "./api.js";

type State =
  | { kind: "idle" }
  | { kind: "running"; done: number; of: number }
  | { kind: "done"; result: RecheckResult; data: DashboardData; at: Date }
  | { kind: "error"; message: string };

/** Fixes the owner marked done in "Your plan" (plan-view.ts keeps them in localStorage). */
function doneFixes(businessId: string): string[] {
  const prefix = `surfaced:done:${businessId}:`;
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(prefix) && localStorage.getItem(k) === "1") out.push(k.slice(prefix.length).replace(/_/g, " "));
  }
  return out;
}

export function Recheck({ d, onOpen, onChecked }: { d: DashboardData; onOpen: (data: DashboardData) => void; onChecked?: () => void }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const me = d.business.name;
  const done = doneFixes(d.business.id);

  const run = async () => {
    setState({ kind: "running", done: 0, of: 0 });
    try {
      const { run_id } = await startRun(me, { website: d.business.website, sample: d.source === "sample", mode: "fast", fresh: true, profile: d.profile, grid: d.grid });
      const data = await followRun(run_id, (e: ProgressEvent) => {
        const a = e.data as { kind?: string; done?: number; of?: number; total?: number } | undefined;
        if (a?.kind === "plan" && a.total) setState({ kind: "running", done: 0, of: a.total });
        if ((a?.kind === "answer" || a?.kind === "missed") && a.of) setState({ kind: "running", done: a.done ?? 0, of: a.of });
      });
      setState({ kind: "done", result: compareChecks(d.answers, data.answers, me), data, at: new Date() });
      onChecked?.();
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="block recheck" id="recheck">
      <header className="block-h">
        <div>
          <h2>Did your change work?</h2>
          <p>
            {d.source === "sample"
              ? "On a real report this asks Google AI Mode the same questions again and compares. Here it replays the made-up sample, so nothing changes."
              : "We ask real Google AI Mode the same questions again, fresh, and compare with this report. Measured answers, not a prediction."}
            {done.length ? ` You marked done: ${done.join(", ")}.` : ""}
          </p>
        </div>
        {state.kind !== "running" && (
          <button className="sm-btn dark" onClick={() => void run()}>
            {state.kind === "done" ? "Re-check again" : "Re-check on real AI"}
          </button>
        )}
      </header>

      {state.kind === "running" && (
        <div className="rc-run">
          <div className="pbar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.of ? Math.round((state.done / state.of) * 100) : 0}>
            <i style={{ width: `${state.of ? Math.max(4, (state.done / state.of) * 100) : 4}%` }} />
          </div>
          <p className="fine">{state.of ? `Asking real AI again · ${state.done} of ${state.of} answers` : "Starting the re-check…"}</p>
        </div>
      )}

      {state.kind === "error" && <p className="plan-warn">{state.message}</p>}

      {state.kind === "done" && <Result r={state.result} me={me} at={state.at} onOpen={() => onOpen(state.data)} />}
    </section>
  );
}

function Result({ r, me, at, onOpen }: { r: RecheckResult; me: string; at: Date; onOpen: () => void }) {
  if (!r.questions) return <p className="fine">The re-check asked different questions from this report, so there's nothing to compare yet.</p>;
  const diff = r.after - r.before;
  return (
    <div className="rc-result">
      <div className="fd-ba">
        <div>
          <span>This report</span>
          <b className="num">{r.before}</b>
          <small>of {r.questions} questions name you</small>
        </div>
        <span className="fd-arrow">→</span>
        <div className="after">
          <span>Real AI now</span>
          <b className="num">{r.after}</b>
          <small>
            of {r.questions} · {at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
          </small>
        </div>
      </div>
      <p className="fd-why">
        {diff > 0
          ? `You were named for ${r.before} of ${r.questions} questions guests ask. Now ${r.after}.`
          : diff < 0
            ? `You were named for ${r.before} of ${r.questions} questions. Now ${r.after}: fewer than before.`
            : `No change yet: named for ${r.after} of ${r.questions} questions, the same as this report. AI can take days to pick up a change.`}
      </p>
      {r.gained.length > 0 && (
        <ul className="rc-list">
          {r.gained.map((g) => (
            <li key={g.prompt_id} className="up">
              Now named for “{g.prompt}”{g.picked.length ? ` (AI picked ${g.picked.join(" and ")} before)` : ""}.
            </li>
          ))}
        </ul>
      )}
      {r.lost.length > 0 && (
        <ul className="rc-list">
          {r.lost.map((g) => (
            <li key={g.prompt_id} className="down">
              No longer named for “{g.prompt}”{g.picked.length ? ` (AI picks ${g.picked.join(" and ")} now)` : ""}.
            </li>
          ))}
        </ul>
      )}
      <p className="fine">
        {r.min_answers === 1
          ? "Each question was asked once this time. AI answers vary from run to run, so a change of one or two questions can be chance; re-check again to confirm. "
          : ""}
        Only questions asked in both checks are compared.{" "}
        <button className="link" onClick={onOpen}>
          Open the new results for {me}
        </button>
      </p>
    </div>
  );
}

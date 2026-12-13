/**
 * "Did your change work?": the fix journey (src/pipeline/journey.ts), with
 * nothing to fill in. We read the owner's site every day and spot their change,
 * see Google pick it up, then re-check real AI on the same questions by itself.
 * A re-check before Google has the change usually shows nothing, so "Check
 * today anyway" says so. The before is the report on screen, the after is what
 * real AI says now.
 */
import { useEffect, useState } from "react";
import { WhyNoChange } from "./WhyNoChange";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { compareChecks, type Recheck as RecheckResult } from "../../src/pipeline/recheck.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getJourney, type JourneyStep, type JourneyView, notMyChange, scanNow, startRun, startWatching } from "./api.js";

type State =
  | { kind: "idle" }
  | { kind: "running"; done: number; of: number }
  | { kind: "done"; result: RecheckResult; data: DashboardData; at: Date }
  | { kind: "error"; message: string };

const STEPS: Array<{ key: Exclude<JourneyStep, "done">; title: string }> = [
  { key: "change", title: "Make a change from your plan" },
  { key: "google", title: "Google reads it" },
  { key: "recheck", title: "Re-check on real AI" },
];
const ORDER: JourneyStep[] = ["change", "google", "recheck", "done"];
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const ago = (iso: string) => {
  const h = Math.round((Date.now() - new Date(iso).getTime()) / 3_600_000);
  return h < 1 ? "just now" : h < 24 ? `${h} hour${h === 1 ? "" : "s"} ago` : day(iso);
};
const host = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

export function Recheck({ d, onOpen, onChecked }: { d: DashboardData; onOpen: (data: DashboardData) => void; onChecked?: () => void }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [view, setView] = useState<JourneyView | null>(null);
  const [busy, setBusy] = useState<"" | "copying" | "looking" | "ignoring">("");
  const [error, setError] = useState("");
  const me = d.business.name;
  const sample = d.source === "sample";

  const act = async (kind: typeof busy, f: () => Promise<JourneyView>) => {
    setBusy(kind);
    setError("");
    try {
      setView(await f());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };

  const watchSite = () => {
    const website = d.business.website;
    if (!website) return;
    return act("copying", () => startWatching(d.business.id, { business_name: me, website, profile: d.profile, grid: d.grid }));
  };

  // Watching starts by itself: a report from before journeys gets its site copied on first view.
  useEffect(() => {
    if (sample) return;
    const id = d.business.id;
    getJourney(id)
      .then((v) => {
        setView(v);
        if (!v.journey) void watchSite();
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.business.id, sample]);

  const run = async () => {
    setState({ kind: "running", done: 0, of: 0 });
    try {
      const { run_id } = await startRun(me, { website: d.business.website, sample, mode: "fast", fresh: true, profile: d.profile, grid: d.grid });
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

  const step = view?.step ?? "change";
  const j = view?.journey ?? null;
  const ch = j?.change;
  // Re-checking before Google has the change usually shows nothing new: say so on the button.
  const early = !sample && step !== "recheck" && step !== "done";

  return (
    <section className="block recheck" id="recheck">
      <header className="block-h">
        <div>
          <h2>Did your change work?</h2>
          <p>
            {sample
              ? "On a real report this asks Google AI Mode the same questions again and compares. Here it replays the made-up sample, so nothing changes."
              : "Nothing to fill in. We read your website every day, spot your change, wait for Google to read it, then ask real AI again."}
          </p>
        </div>
      </header>

      {!sample && (
        <ol className="fj-steps">
          {STEPS.map((s, i) => {
            const status = ORDER.indexOf(step) > i ? "done" : step === s.key ? "now" : "later";
            return (
              <li key={s.key} className={`fj-step ${status}`}>
                <span className="fj-dot" aria-hidden="true">{status === "done" ? "✓" : status === "now" ? <i className="fj-pulse" /> : i + 1}</span>
                <div className="fj-body">
                  <h3>{status === "done" && s.key === "change" ? "Spotted your change" : status === "done" && s.key === "google" ? "Google has read it" : s.title}</h3>

                  {s.key === "change" && !ch && (
                    <>
                      <p className="fine">
                        {busy === "copying"
                          ? "Reading your website…"
                          : j
                            ? `Watching ${host(j.pages[0]?.url ?? j.website ?? "")}${j.pages.length > 1 ? ` and ${j.pages.length - 1} more page${j.pages.length === 2 ? "" : "s"}` : ""} · last read ${ago(j.last_scan ?? j.copied_at)}. Change your site and we'll spot it, usually within a day.`
                            : d.business.website
                              ? "We'll start watching your website."
                              : "We don't know your website yet. Run a check with your website to start watching it."}
                      </p>
                      {j?.previous && <p className="fine">Your last change was re-checked on {day(j.previous.rechecked_at)}.</p>}
                      {j && (
                        <button className="sm-btn" disabled={!!busy} onClick={() => void act("looking", () => scanNow(d.business.id))}>
                          {busy === "looking" ? "Reading your site…" : "Look now"}
                        </button>
                      )}
                    </>
                  )}
                  {s.key === "change" && ch && (
                    <>
                      <blockquote className="fj-quote">
                        {ch.lines.slice(0, 3).map((l) => (
                          <span key={l}>{l}</span>
                        ))}
                      </blockquote>
                      <p className="fine">
                        New on <a href={ch.url} target="_blank" rel="noreferrer">{host(ch.url)}</a> · spotted {ago(ch.at)}
                        {step === "google" && (
                          <>
                            {" · "}
                            <button className="linklike" disabled={!!busy} onClick={() => void act("ignoring", () => notMyChange(d.business.id))}>
                              That's not my change
                            </button>
                          </>
                        )}
                      </p>
                    </>
                  )}

                  {s.key === "google" && ch && status !== "later" && (
                    <p className="fine">
                      {j?.indexed?.ok
                        ? `Google finds “${ch.phrase}” on your site.`
                        : `Google re-reads pages on its own schedule, usually within a few days to two weeks. We search for your new words every day.`}{" "}
                      {!j?.indexed?.ok && (
                        <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">
                          Speed it up in Search Console
                        </a>
                      )}
                    </p>
                  )}

                  {s.key === "recheck" && ch && (
                    <p className="fine">
                      {step === "done" && j?.rechecked_at
                        ? `Re-checked on ${day(j.rechecked_at)}. What changed is in your weekly checks below.`
                        : step === "recheck"
                          ? "Google has your change. We'll ask real AI the same questions within the hour."
                          : `Runs by itself as soon as Google has it, or on ${view?.recheck_at ? day(view.recheck_at) : "a week after your change"} at the latest.`}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {error && (
        <div className="plan-warn" role="status">
          <p>{error}</p>
          {!j && d.business.website && <button className="sm-btn" disabled={!!busy} onClick={() => void watchSite()}>Retry website monitoring</button>}
        </div>
      )}

      <div className="fj-act">
        {state.kind !== "running" && (
          <button className={`sm-btn ${early ? "" : "dark"}`} onClick={() => void run()}>
            {state.kind === "done" ? "Re-check again" : early ? "Check today anyway" : "Re-check on real AI now"}
          </button>
        )}
        {early && state.kind === "idle" && <span className="fine">Google may not have your change yet, so today's answers will likely look the same.</span>}
      </div>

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
      {/* No real gain: the agent works out why, from the answers this re-check just got. */}
      {state.kind === "done" && state.result.questions > 0 && !(state.result.after > state.result.before && state.result.verdict === "likely_real") && (
        <WhyNoChange d={state.data} recheck={{ before: state.result.before, after: state.result.after, questions: state.result.questions }} auto />
      )}
    </section>
  );
}

function Result({ r, me, at, onOpen }: { r: RecheckResult; me: string; at: Date; onOpen: () => void }) {
  if (!r.questions) return <p className="fine">The re-check asked different questions from this report, so there's nothing to compare yet.</p>;
  const diff = r.after - r.before;
  const real = r.verdict === "likely_real";
  const need = diff > 0 ? r.needed.up : r.needed.down;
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
      {(diff !== 0 || r.min_answers === 1) && (
        <p className="rc-verdict">
          {diff !== 0 && <span className={`pill ${real ? "yes" : ""}`}>{real ? "Likely a real change" : "Within normal variation"}</span>}
          {r.min_answers === 1 && <span className="pill">Single answers compared</span>}
        </p>
      )}
      <p className="fd-why">
        {diff === 0
          ? `No change yet: named for ${r.after} of ${r.questions} questions, the same as this report. AI can take days to pick up a change.`
          : real
            ? diff > 0
              ? `You were named for ${r.before} of ${r.questions} questions guests ask. Now ${r.after}. Checks like this with nothing changed rarely move that much.`
              : `You were named for ${r.before} of ${r.questions} questions. Now ${r.after}: fewer than before, by more than checks like this move on their own.`
            : `Named for ${r.after} of ${r.questions} questions, ${diff > 0 ? "up" : "down"} from ${r.before}. Real AI answers change by this much between checks even with nothing changed, so this isn't evidence of a real ${diff > 0 ? "gain" : "drop"}.${need ? ` It would take a move of ${need} or more to stand out.` : ""}`}
      </p>
      {!real && (r.gained.length > 0 || r.lost.length > 0) && <p className="fine">The questions that flipped, which at this size could be chance:</p>}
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
          ? "Only single answers were compared: at least one check asked each question once, and single AI answers vary from run to run. Re-check again to confirm. "
          : ""}
        Only questions asked in both checks are compared.{" "}
        <button className="link" onClick={onOpen}>
          Open the new results for {me}
        </button>
      </p>
    </div>
  );
}

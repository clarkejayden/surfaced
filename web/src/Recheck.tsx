/**
 * "Did your change work?": the fix journey (src/pipeline/journey.ts). The owner
 * makes a change, we confirm it's live on the page and that Google has read it,
 * then real AI is re-checked on the same questions, by itself. A re-check
 * before Google has the change usually shows nothing, so "Check today anyway"
 * says so. The before is the report on screen, the after is what real AI says.
 */
import { useEffect, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { compareChecks, type Recheck as RecheckResult } from "../../src/pipeline/recheck.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { followRun, getJourney, type JourneyStep, type JourneyView, resetJourney, startJourney, startRun, verifyJourney } from "./api.js";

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

const STEPS: Array<{ key: Exclude<JourneyStep, "done">; title: string }> = [
  { key: "change", title: "Make the change" },
  { key: "live", title: "It's live on your page" },
  { key: "google", title: "Google has read it" },
  { key: "recheck", title: "Re-check on real AI" },
];
const ORDER: JourneyStep[] = ["change", "live", "google", "recheck", "done"];
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function Recheck({ d, onOpen, onChecked }: { d: DashboardData; onOpen: (data: DashboardData) => void; onChecked?: () => void }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [view, setView] = useState<JourneyView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const me = d.business.name;
  const done = doneFixes(d.business.id);
  const sample = d.source === "sample";

  useEffect(() => {
    if (sample) return;
    getJourney(d.business.id)
      .then(setView)
      .catch(() => setView({ journey: null, step: "change", recheck_at: null }));
  }, [d.business.id, sample]);

  const act = async (f: () => Promise<JourneyView>) => {
    setBusy(true);
    setError("");
    try {
      setView(await f());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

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
              : "AI can only reflect a change after Google has read your page again, which usually takes days. We take you through it and re-check real AI once Google has your change."}
          </p>
        </div>
      </header>

      {!sample && (
        <ol className="fj-steps">
          {STEPS.map((s, i) => {
            const status = ORDER.indexOf(step) > i ? "done" : step === s.key ? "now" : "later";
            return (
              <li key={s.key} className={`fj-step ${status}`}>
                <span className="fj-dot" aria-hidden="true">{status === "done" ? "✓" : i + 1}</span>
                <div className="fj-body">
                  <h3>{s.title}</h3>
                  {s.key === "change" && (status === "now" ? <ChangeForm d={d} done={done} busy={busy} onStart={(body) => void act(() => startJourney(d.business.id, body))} /> : j && <p className="fine">{j.change} · <a href={j.url} target="_blank" rel="noreferrer">{j.url.replace(/^https?:\/\//, "")}</a> · {day(j.changed_at)}</p>)}
                  {s.key === "live" && j && status !== "later" && (
                    <p className="fine">
                      {j.live?.ok
                        ? j.phrase
                          ? `We found “${j.phrase}” on your page.`
                          : "Your page loads. Add a few words from the new text next time and we can confirm the change itself."
                        : j.live
                          ? j.phrase
                            ? `We couldn't find “${j.phrase}” on ${j.url.replace(/^https?:\/\//, "")} yet. Check the change is published, then look again.`
                            : "Your page didn't load for us. Check the address, then look again."
                          : "Looking for your change…"}
                    </p>
                  )}
                  {s.key === "google" && j && status !== "later" && (
                    <p className="fine">
                      {j.indexed?.ok
                        ? `Google has it: a search for “${j.phrase}” finds your page.`
                        : j.indexed?.already
                          ? `Google already finds “${j.phrase}” on your site, so those words were there before your change and can't show it. Start a new change with words that are new on the page, or we'll re-check on ${view?.recheck_at ? day(view.recheck_at) : "a week after your change"}.`
                          : j.phrase
                          ? "Google re-reads pages on its own schedule, usually within a few days to two weeks. We search for your new words every day. To speed it up, open Google Search Console, inspect the page and click Request indexing."
                          : `Without words to search for, we can't see when Google has it, so we'll re-check on ${view?.recheck_at ? day(view.recheck_at) : "a week after your change"}.`}{" "}
                      {!j.indexed?.ok && j.phrase && (
                        <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">
                          Open Search Console
                        </a>
                      )}
                    </p>
                  )}
                  {s.key === "recheck" && j && (
                    <p className="fine">
                      {step === "done" && j.rechecked_at
                        ? `Re-checked on ${day(j.rechecked_at)}. What changed is in your weekly checks below.`
                        : step === "recheck"
                          ? "Google has your change. We'll ask real AI the same questions within the hour, or re-check now."
                          : `Runs by itself ${view?.recheck_at ? `on ${day(view.recheck_at)}` : "once Google has your change"}, or as soon as Google has it.`}
                    </p>
                  )}
                  {(s.key === "live" || s.key === "google") && status === "now" && j && !j.indexed?.already && (
                    <button className="sm-btn" disabled={busy} onClick={() => void act(() => verifyJourney(d.business.id))}>
                      {busy ? "Looking…" : "Look again"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {error && <p className="plan-warn">{error}</p>}

      <div className="fj-act">
        {state.kind !== "running" && (
          <button className={`sm-btn ${early ? "" : "dark"}`} onClick={() => void run()}>
            {state.kind === "done" ? "Re-check again" : early ? "Check today anyway" : "Re-check on real AI now"}
          </button>
        )}
        {early && state.kind === "idle" && <span className="fine">Google may not have your change yet, so today's answers will likely look the same.</span>}
        {j && (step === "done" || step === "recheck" || j.indexed?.already || (j.live && !j.live.ok)) && (
          <button className="sm-btn" disabled={busy} onClick={() => void act(() => resetJourney(d.business.id))}>
            Start a new change
          </button>
        )}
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
    </section>
  );
}

/** Step 1: what the owner changed, where, and a few words to look for. */
function ChangeForm({ d, done, busy, onStart }: { d: DashboardData; done: string[]; busy: boolean; onStart: (body: Record<string, unknown>) => void }) {
  const [change, setChange] = useState(done.join(", "));
  const [url, setUrl] = useState(d.business.website ?? "");
  const [phrase, setPhrase] = useState("");
  const full = (u: string) => (u.trim() && !/^https?:\/\//.test(u.trim()) ? `https://${u.trim()}` : u.trim());
  return (
    <form
      className="fj-form"
      onSubmit={(e) => {
        e.preventDefault();
        onStart({ business_name: d.business.name, website: d.business.website, profile: d.profile, grid: d.grid, change, url: full(url), phrase });
      }}
    >
      <p className="fine">
        Make one of the changes in <a href="#plan">your plan</a> on your website or Google listing, then tell us here.
      </p>
      <label>
        <span>What did you change?</span>
        <input required value={change} onChange={(e) => setChange(e.target.value)} placeholder="Added our hours and late-night slices to the homepage" />
      </label>
      <label>
        <span>Which page?</span>
        <input required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourplace.com" />
      </label>
      <label>
        <span>A few words from the new text <i>(optional)</i></span>
        <input value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="open until 4am" />
        <small>So we can find your change on the page, then see when Google has it.</small>
      </label>
      <button className="sm-btn dark" type="submit" disabled={busy}>
        {busy ? "Looking for it…" : "I've made my change"}
      </button>
    </form>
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

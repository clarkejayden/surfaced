/**
 * The Apply agent (Ascend), inside the Apply sheet: "Let the agent do it".
 * Runs src/apply/agent.ts as a live run: its questions appear as cards the
 * owner answers, every step streams in (files read and edited, the pull
 * request), and screenshots of the site before and of the preview after show
 * what changed, so the owner watches the work instead of a spinner.
 */
import { useRef, useState } from "react";
import type { DashboardData, FixView } from "../../src/pipeline/dashboard.js";
import type { Activity } from "../../src/pipeline/activity.js";
import type { ApplyResult } from "../../src/apply/agent.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { answerQuestion, followRun } from "./api.js";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity";
import { ApprovalCard, type ApprovalCardStatus } from "@/components/agents/approval-card";
import { ReasoningText } from "@/components/agents/loading-states/reasoning-text";

type Question = Extract<Activity, { kind: "question" }>;
type Shot = { url: string; image: string; label?: string };
type PR = Extract<Activity, { kind: "pr" }>;
type Connect = Extract<Activity, { kind: "connect" }>;

/** This browser's connection key: the owner's connected accounts are stored under it, on our server. */
function connectionKey(): string {
  const k = "surfaced:connection-key";
  let v = localStorage.getItem(k);
  if (!v) {
    v = `${crypto.randomUUID()}-${crypto.randomUUID()}`;
    localStorage.setItem(k, v);
  }
  return v;
}

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

async function startAgent(d: DashboardData, f: FixView): Promise<string> {
  const r = await fetch("/api/apply-agent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ connection_key: connectionKey(), business: { id: d.business.id, name: d.business.name, website: d.business.website }, fix: { id: f.id, title: f.title, why: f.why, where: f.where, text: f.text } }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body.run_id;
}

export function ApplyAgent({ d, f, onSnippet }: { d: DashboardData; f: FixView; onSnippet?: () => void }) {
  const [phase, setPhase] = useState<"idle" | "running" | "done" | "error">("idle");
  const [items, setItems] = useState<AgentActivityItem[]>([]);
  const [current, setCurrent] = useState("Getting ready…");
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState<ApprovalCardStatus>("pending");
  const [shots, setShots] = useState<Shot[]>([]);
  const [pr, setPr] = useState<PR | null>(null);
  const [connect, setConnect] = useState<Connect | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const runId = useRef("");
  const started = useRef(0);

  const onEvent = (e: ProgressEvent) => {
    if (e.step === "done" || !e.message) return;
    const a = e.data as Activity | undefined;
    if (a?.kind === "question") {
      setAsking("pending");
      setQuestion(a);
      setCurrent(a.title);
      return;
    }
    if (a?.kind === "answered") setQuestion((q) => (q?.id === a.id ? null : q));
    if (a?.kind === "screenshot") setShots((s) => [...s, { url: a.url, image: a.image, label: a.label }]);
    if (a?.kind === "pr") setPr(a);
    if (a?.kind === "connect") setConnect(a);
    if (a?.kind === "connected") setConnect(null);
    setCurrent(e.message);
    setItems((all) => {
      const settled = all.map((it) => (it.type === "step" && it.status === "active" ? { ...it, status: "complete" as const } : it));
      const key = String(all.length);
      if (a?.kind === "agent" && a.action === "read") return [...settled, { id: key, type: "tool", action: "read", target: /^https?:/.test(a.text) ? host(a.text) : a.text, detail: a.looking_for ? `for ${a.looking_for}` : undefined }];
      if (a?.kind === "agent" && a.action === "edit") return [...settled, { id: key, type: "tool", action: "edit", target: a.text, additions: a.additions, deletions: a.deletions }];
      if (a?.kind === "agent" && a.action === "note") return [...settled, { id: key, type: "trace", kind: "message", label: e.message }];
      if (a?.kind === "connected") return [...settled, { id: key, type: "trace", kind: "message", label: e.message }];
      if (a?.kind === "answered") return [...settled, { id: key, type: "trace", kind: "message", label: `You: ${a.label}` }];
      if (a?.kind === "screenshot") return [...settled, { id: key, type: "trace", kind: "read", label: `${a.label ?? "Screenshot"}: ${host(a.url)}` }];
      return [...settled, { id: key, type: "step", label: e.message, status: "active" }];
    });
  };

  const run = async () => {
    setPhase("running");
    setItems([]);
    setShots([]);
    setPr(null);
    setConnect(null);
    setResult(null);
    setQuestion(null);
    setError("");
    started.current = performance.now();
    const tick = window.setInterval(() => setElapsed((performance.now() - started.current) / 1000), 500);
    try {
      runId.current = await startAgent(d, f);
      const r = await followRun<ApplyResult>(runId.current, onEvent);
      setResult(r);
      setItems((all) => all.map((it) => (it.type === "step" ? { ...it, status: "complete" } : it)));
      setPhase("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    } finally {
      window.clearInterval(tick);
      setQuestion(null);
      setConnect(null);
    }
  };

  const answer = async (value: string | undefined) => {
    if (!question || !value) return;
    setAsking("submitting");
    try {
      await answerQuestion(runId.current, question.id, value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setAsking("pending");
    }
  };

  const clock = `${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, "0")}`;

  return (
    <div className="aa">
      <header className="why-h">
        <div>
          <h3>Let the agent apply it</h3>
          <p className="fine">It asks where your site lives, makes the change in your code and opens a pull request you approve. You watch every step. Part of Ascend.</p>
        </div>
        {(phase === "idle" || phase === "error") && (
          <button className="sm-btn dark" onClick={() => void run()}>
            {phase === "error" ? "Try again" : "Start"}
          </button>
        )}
      </header>

      {phase === "running" && !question && (
        <div className="why-live">
          <ReasoningText phrases={[current]} variant="swap" />
        </div>
      )}

      {question && (
        <div className="ck-ask aa-ask">
          <ApprovalCard
            key={question.id}
            status={asking}
            questions={[{ id: question.id, title: question.title, description: question.description, options: question.options, autoAdvance: false }]}
            submitLabel="Continue"
            onSubmit={(a) => void answer(a[question.id]?.selected[0])}
          />
        </div>
      )}

      {connect && (
        <div className="aa-connect">
          <div>
            <b>Connect your GitHub</b>
            <small>Sign in with GitHub so the agent can open a pull request on your site's repo. It never merges: you do.</small>
          </div>
          <button className="sm-btn dark" onClick={() => window.open(connect.url, "surfaced-github", "width=640,height=760")}>
            Connect GitHub
          </button>
        </div>
      )}

      {shots.length > 0 && (
        <div className={`aa-shots n${Math.min(shots.length, 2)}`}>
          {shots.slice(-2).map((s) => (
            <figure key={s.image.slice(-32) + s.url}>
              <figcaption>
                <span className="why-where">{s.label ?? "Screenshot"}</span> {host(s.url)}
              </figcaption>
              <a href={s.url} target="_blank" rel="noopener">
                <img src={s.image} alt={`${s.label ?? "Screenshot"} of ${host(s.url)}`} />
              </a>
            </figure>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="why-stream">
          <AgentActivity
            items={items}
            contentType="mixed"
            status={phase === "running" ? "working" : "complete"}
            duration={elapsed}
            maxHeight={300}
            activeLabel={<span>Working · {clock}</span>}
            summary={`Finished in ${clock}`}
            labels={{ workingMixed: "Working…" }}
          />
        </div>
      )}

      {pr && (
        <div className="aa-pr">
          <span className="pill yes">PR #{pr.number}</span>
          <div>
            <b>{pr.title}</b>
            <small>{pr.files.join(", ")}: nothing goes live until you merge.</small>
          </div>
          <a className="sm-btn dark" href={pr.url} target="_blank" rel="noopener">
            Review and merge
          </a>
        </div>
      )}

      {result && result.status !== "pr" && (
        <div className="aa-done">
          <p>{result.message}</p>
          {result.place && (
            <p className="fine">
              {result.place.how}{" "}
              {result.place.link && (
                <a href={result.place.link} target="_blank" rel="noopener">
                  Open {result.place.label}
                </a>
              )}
            </p>
          )}
          {result.status === "snippet" && onSnippet && (
            <button className="sm-btn" onClick={onSnippet}>
              Set up one-click publish
            </button>
          )}
        </div>
      )}
      {result?.status === "pr" && result.preview_url && (
        <p className="fine">
          Preview:{" "}
          <a href={result.preview_url} target="_blank" rel="noopener">
            {host(result.preview_url)}
          </a>
        </p>
      )}
      {error && <p className="plan-warn">{error}</p>}
    </div>
  );
}

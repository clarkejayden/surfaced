/**
 * "Why didn't it improve?": the diagnosis agent (src/pipeline/diagnose.ts) as a
 * live agent stream. While it works, its steps stream in (beUI Agent Activity):
 * the pages it reads and, after each, one sentence on what that page shows;
 * the current step shimmers on top (beUI Reasoning Text). When it's done the
 * steps fold away and the diagnosis streams in word by word inside beUI's
 * Streaming Response, with every page AI leaned on in its sources list, each
 * marked yours / within reach / out of your hands.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import type { Diagnosis, SourceKind } from "../../src/pipeline/diagnose.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import type { Activity } from "../../src/pipeline/activity.js";
import { followRun } from "./api.js";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity";
import { ReasoningText } from "@/components/agents/loading-states/reasoning-text";
import { StreamingResponse } from "@/components/agents/streaming-response";
import type { CitationItem } from "@/components/agents/citations";

const KIND: Record<SourceKind, string> = { yours: "Yours to change", reachable: "Within reach", out_of_reach: "Out of your hands" };
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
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

/** The diagnosis as blocks of text, in the order they stream in. */
type Block = { kind: "p" | "h" | "li"; text: string; where?: string };
function blocksOf(dx: Diagnosis, counts: Record<SourceKind, number>): Block[] {
  const out: Block[] = [{ kind: "p", text: dx.summary }];
  out.push({ kind: "p", text: `Of the sites AI leaned on, ${counts.yours} ${counts.yours === 1 ? "is" : "are"} yours, ${counts.reachable} ${counts.reachable === 1 ? "is" : "are"} within reach, and ${counts.out_of_reach} ${counts.out_of_reach === 1 ? "is" : "are"} out of your hands.` });
  if (dx.actions.length) {
    out.push({ kind: "h", text: "What to do" });
    for (const a of dx.actions) {
      const where = a.where.replace(/[()]/g, "").trim();
      // A label for where, unless the step already names it ("Get onto resy.com").
      out.push({ kind: "li", where: a.action.toLowerCase().includes(where.toLowerCase()) ? undefined : where, text: `${a.action.trim().replace(/[.!]+$/, "")}. ${a.why.trim()}` });
    }
  }
  if (dx.cant_fix.length) {
    out.push({ kind: "h", text: "What can't be fixed" });
    for (const c of dx.cant_fix) out.push({ kind: "li", text: c });
  }
  if (dx.closest.length) out.push({ kind: "p", text: `Closest to winning: ${dx.closest.map((q) => `“${q}”`).join(", ")}.` });
  if (dx.by === "rules") out.push({ kind: "p", text: "A quick read from the sources alone: our agent wasn't available for a closer look." });
  return out;
}

/** Reveal text a few characters at a time, like it's being written. Instant when motion is reduced. */
function useTypewriter(total: number, run: boolean, perFrame = 6) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(total);
    let raf = 0;
    const step = () => {
      setShown((n) => {
        const next = Math.min(total, n + perFrame);
        if (next < total) raf = requestAnimationFrame(step);
        return next;
      });
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [total, run, perFrame]);
  return shown;
}

export function WhyNoChange({ d, recheck, auto = false }: { d: DashboardData; recheck?: { before: number; after: number; questions: number }; auto?: boolean }) {
  const [phase, setPhase] = useState<"idle" | "running" | "done" | "error">("idle");
  const [items, setItems] = useState<AgentActivityItem[]>([]);
  const [current, setCurrent] = useState("Looking at the questions AI leaves you out of…");
  const [dx, setDx] = useState<Diagnosis | null>(null);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(0);

  const run = async () => {
    setPhase("running");
    setItems([]);
    setDx(null);
    setError("");
    started.current = performance.now();
    const tick = window.setInterval(() => setElapsed((performance.now() - started.current) / 1000), 500);
    try {
      const id = await startDiagnosis(d, recheck);
      const result = await followRun<Diagnosis>(id, (e: ProgressEvent) => {
        if (e.step === "done" || !e.message) return;
        const a = e.data as Activity | undefined;
        setCurrent(e.message);
        setItems((all) => {
          // Every new row finishes the one before it.
          const settled = all.map((it) => (it.type === "step" && it.status === "active" ? { ...it, status: "complete" as const } : it));
          const key = String(all.length);
          if (a?.kind === "agent" && a.action === "read") return [...settled, { id: key, type: "tool", action: "read", target: host(a.text), detail: a.looking_for ? `for ${a.looking_for}` : undefined }];
          if (a?.kind === "agent" && a.action === "note" && a.text !== "start") return [...settled, { id: key, type: "trace", kind: "message", label: e.message }];
          return [...settled, { id: key, type: "step", label: e.message, status: "active" }];
        });
      });
      setDx(result);
      setItems((all) => all.map((it) => (it.type === "step" ? { ...it, status: "complete" } : it)));
      setPhase("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase("error");
    } finally {
      window.clearInterval(tick);
      setElapsed((performance.now() - started.current) / 1000);
    }
  };

  useEffect(() => {
    if (auto && d.source !== "sample") void run();
    // One diagnosis per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reads = items.filter((i) => i.type === "tool").length;
  const clock = `${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, "0")}`;

  return (
    <div className="why">
      <header className="why-h">
        <div>
          <h3>{recheck ? "Why didn't it improve?" : "Ask the agent why"}</h3>
          <p className="fine">Our agent reads the pages AI leaned on when it left you out, and tells you what you can change and what you can't.</p>
        </div>
        {(phase === "idle" || phase === "error") && (
          <button className="sm-btn dark" onClick={() => void run()}>
            {phase === "error" ? "Try again" : "Find out why"}
          </button>
        )}
      </header>

      {phase === "running" && (
        <div className="why-live">
          <ReasoningText phrases={[current]} variant="swap" />
        </div>
      )}

      {phase !== "idle" && items.length > 0 && (
        <div className="why-stream">
          <AgentActivity
            items={items}
            contentType="mixed"
            status={phase === "running" ? "working" : "complete"}
            duration={elapsed}
            maxHeight={320}
            collapseOnComplete
            activeLabel={<span>Working · {clock}</span>}
            summary={`Read ${reads} page${reads === 1 ? "" : "s"} in ${clock}`}
            labels={{ workingMixed: "Working…" }}
          />
        </div>
      )}

      {error && <p className="plan-warn">{error}</p>}
      {dx && <Answer dx={dx} onRetry={() => void run()} />}
    </div>
  );
}

/** The diagnosis, streaming in, with every page AI leaned on as its sources. */
function Answer({ dx, onRetry }: { dx: Diagnosis; onRetry: () => void }) {
  const sources = useMemo(() => {
    const by = new Map<string, { url: string; kind: SourceKind; mentions_you: boolean | null; note: string; n: number }>();
    for (const q of dx.questions) {
      const seen = new Set<string>();
      for (const s of q.sources) {
        if (seen.has(s.domain)) continue;
        seen.add(s.domain);
        const was = by.get(s.domain);
        by.set(s.domain, was ? { ...was, n: was.n + 1, note: was.note || s.note } : { url: s.url, kind: s.kind, mentions_you: s.mentions_you, note: s.note, n: 1 });
      }
    }
    // What you can act on first: yours, then within reach, then the rest; most-cited first within each.
    const order: SourceKind[] = ["yours", "reachable", "out_of_reach"];
    return [...by].sort((a, b) => order.indexOf(a[1].kind) - order.indexOf(b[1].kind) || b[1].n - a[1].n);
  }, [dx]);

  const counts = useMemo(() => {
    const c: Record<SourceKind, number> = { yours: 0, reachable: 0, out_of_reach: 0 };
    for (const [, s] of sources) c[s.kind]++;
    return c;
  }, [sources]);
  const blocks = useMemo(() => blocksOf(dx, counts), [dx, counts]);
  const total = blocks.reduce((n, b) => n + b.text.length, 0);
  const shown = useTypewriter(total, true);
  const streaming = shown < total;

  const citations: CitationItem[] = sources.slice(0, 30).map(([domain, s]) => ({
    id: domain,
    title: (
      <span className="why-src">
        <span className={`why-kind ${s.kind}`}>{KIND[s.kind]}</span> {domain}
        {s.mentions_you === false ? <em> · doesn't mention you</em> : s.mentions_you ? <em> · mentions you</em> : null}
      </span>
    ),
    domain: s.note || `${s.n} question${s.n === 1 ? "" : "s"}`,
    url: s.url,
  }));

  // Cut the text at what's been "written" so far.
  let left = shown;
  const visible = blocks
    .map((b) => {
      const take = Math.max(0, Math.min(b.text.length, left));
      left -= b.text.length;
      return { ...b, text: b.text.slice(0, take), partial: take < b.text.length && take > 0, empty: take === 0 };
    })
    .filter((b) => !b.empty);

  return (
    <StreamingResponse
      className="why-answer"
      status={streaming ? "streaming" : "complete"}
      copyText={blocks.map((b) => (b.kind === "li" ? `- ${b.where ? `[${b.where}] ` : ""}${b.text}` : b.text)).join("\n\n")}
      onRetry={onRetry}
      sources={citations}
      showActions={!streaming}
    >
      <div className="why-text">
        {visible.map((b, i) =>
          b.kind === "h" ? (
            <h4 key={i}>{b.text}</h4>
          ) : b.kind === "li" ? (
            <p key={i} className="why-li">
              {b.where && <span className="why-where">{b.where}</span>}
              {b.text}
              {b.partial && <span className="why-caret" aria-hidden="true" />}
            </p>
          ) : (
            <p key={i}>
              {b.text}
              {b.partial && <span className="why-caret" aria-hidden="true" />}
            </p>
          ),
        )}
      </div>
    </StreamingResponse>
  );
}

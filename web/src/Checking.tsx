/**
 * The checking screen: beUI's Agent Activity (beui.dev/components/agents/agent-activity)
 * fed by the run's live events, with the findings adding up beside it.
 *
 * Each AI answer is a search row: the question asked, whether it named you,
 * and the places it named (yours highlighted). The panel on the right turns
 * those into evidence while the run is still going: how often you're named,
 * who gets picked instead, the sites AI cites, a sentence it actually wrote,
 * and a screenshot of your homepage taken through String.
 */
import { AlertTriangle, Building2, CircleCheck, Globe, MapPin, Search, Users } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Activity } from "../../src/pipeline/activity.js";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import type { ProgressEvent } from "../../src/shared/types.js";
import { answerQuestion, followRun, startRun } from "./api.js";
import type { ProfileId } from "../../src/pipeline/profiles.js";
import { AgentActivity, type AgentActivityItem } from "@/components/agents/agent-activity";
import { ApprovalCard, type ApprovalCardStatus } from "@/components/agents/approval-card";
import { cn } from "@/lib/utils";

export interface CheckRun {
  business: string;
  website?: string;
  sample?: boolean;
  mode?: "fast" | "full";
  /** The kind of place (restaurant, experience, quad); unset: chosen from the name. */
  profile?: ProfileId;
}

type Answer = Extract<Activity, { kind: "answer" }>;
type Fact = Extract<Activity, { kind: "fact" }>;
type Question = Extract<Activity, { kind: "question" }>;

const WAITING = "Waiting for you";
const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

interface Findings {
  answers: number;
  expected: number;
  namedYou: number;
  rivals: Map<string, number>;
  sites: Map<string, number>;
  latest?: Answer;
  screenshot?: { url: string; image: string };
  /** Facts checked so far, in the order they came back. */
  facts: Fact[];
  /** The business as the check identified it (what AI answers name), at first what the owner typed. */
  me: string;
  /** The question the check is waiting on, asked by the agent that identifies the business. */
  question?: Question;
}

const emptyFindings = (me: string): Findings => ({ answers: 0, expected: 0, namedYou: 0, rivals: new Map(), sites: new Map(), facts: [], me });

/** A wrong fact as one sentence an owner reads at a glance. */
export function factSentence(f: Fact): string {
  // "Friday closing time" -> "friday closing time" would lose the capital on Friday.
  const what = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(f.fact) ? f.fact : f.fact.charAt(0).toLowerCase() + f.fact.slice(1);
  const yesNo = /^(yes|no)\b/i.test(f.truth);
  const truth = yesNo ? f.truth.toLowerCase() : f.truth;
  if (!f.said) return `AI isn't sure about your ${what}. ${yesNo ? `The answer is ${truth}` : `It's ${truth}`}.`;
  return yesNo ? `AI says “${f.said}” about your ${what}. The answer is ${truth}.` : `AI says your ${what} is ${f.said}. It's ${truth}.`;
}

/** One event in, the feed rows and the findings out. Pure, so it's easy to follow. */
function apply(items: AgentActivityItem[], f: Findings, e: ProgressEvent): [AgentActivityItem[], Findings] {
  const me = f.me;
  const a = e.data as Activity | undefined;
  const id = `${items.length}`;
  // Every new row finishes the step before it.
  const settled = items.map((it) => (it.type === "step" && it.status === "active" ? { ...it, status: "complete" as const } : it));
  const step = (label: ReactNode, meta?: ReactNode): AgentActivityItem => ({ id, type: "step", label, meta, status: "active" });

  switch (a?.kind) {
    case "agent":
      if (a.action === "read") return [[...settled, { id, type: "tool", action: "read", target: hostOf(a.text) }], f];
      if (a.action === "search") return [[...settled, step(<>Looking up <b className="font-medium text-foreground">“{a.text}”</b> on Google Maps</>)], f];
      return [[...settled, { id, type: "trace", kind: "message", label: a.text }], f];
    case "question":
      return [[...settled, step(a.title, WAITING)], { ...f, question: a }];
    case "answered":
      return [
        // The question's row no longer waits.
        [...settled.map((it) => (it.type === "step" && it.meta === WAITING ? { ...it, meta: undefined } : it)), step(<>You picked <b className="font-medium text-foreground">{a.label}</b></>)],
        { ...f, question: f.question?.id === a.id ? undefined : f.question },
      ];
    case "found":
      return [
        [...settled, step(<>Found <b className="font-medium text-foreground">{a.name}</b>{a.address ? ` · ${a.address}` : ""}</>, a.rating ? `${a.rating}★` : undefined)],
        { ...f, me: a.name },
      ];
    case "rivals":
      return [
        [
          ...settled,
          {
            id,
            type: "search",
            query: `${a.total} places nearby compete for the same guests`,
            results: a.names.map((n, i) => ({ id: `${id}-${i}`, title: n, icon: <Building2 className="size-3" /> })),
            moreCount: a.total > a.names.length ? a.total - a.names.length : undefined,
          },
        ],
        f,
      ];
    case "page":
      return [
        [
          ...settled,
          a.ok
            ? { id, type: "tool", action: "read", target: <>{hostOf(a.url)}{a.words ? <span className="text-muted-foreground"> · {a.words.toLocaleString("en-US")} words</span> : null}</> }
            : step("Your website didn't load for us"),
        ],
        f,
      ];
    case "screenshot":
      return [items, { ...f, screenshot: { url: a.url, image: a.image } }];
    case "plan":
      return [[...settled, step(<>Asking AI <b className="font-medium text-foreground">{a.total}</b> questions guests ask</>, a.engines.map((x) => ENGINE[x] ?? x).join(" · "))], { ...f, expected: a.total }];
    case "fact": {
      const wrong = a.label !== "correct";
      const row: AgentActivityItem = {
        id,
        type: "trace",
        kind: "read",
        icon: wrong ? <AlertTriangle className="size-3.5 text-destructive" /> : <CircleCheck className="size-3.5 text-success" />,
        label: <span className={wrong ? "text-destructive" : undefined}>{a.fact}</span>,
        detail: wrong ? (a.said ? `AI says ${a.said} · actually ${a.truth}` : `AI isn't sure · actually ${a.truth}`) : `Right: ${a.truth}`,
      };
      return [[...settled, row], { ...f, facts: [...f.facts, a] }];
    }
    case "missed":
      return [[...settled, { id, type: "trace", kind: "message", label: `${ENGINE[a.engine] ?? a.engine} didn't answer`, detail: `“${a.query}”` }], f];
    case "answer": {
      const rivals = new Map(f.rivals);
      for (const n of a.named) if (n !== me) rivals.set(n, (rivals.get(n) ?? 0) + 1);
      const sites = new Map(f.sites);
      for (const s of a.sources) sites.set(s.domain, (sites.get(s.domain) ?? 0) + 1);
      const row: AgentActivityItem = {
        id,
        type: "search",
        query: (
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{ENGINE[a.engine] ?? a.engine}</span>
            <span className="min-w-0 truncate text-foreground/90">“{a.query}”</span>
            <span
              className={cn(
                "shrink-0 rounded-full border px-2 py-px text-[11px]",
                a.named_target ? "border-you/30 bg-you-soft text-you" : "border-border text-muted-foreground",
              )}
            >
              {a.named_target ? "Named you" : "Not you"}
            </span>
          </span>
        ),
        results: a.named.length
          ? a.named.map((n, i) => ({
              id: `${id}-${i}`,
              title: n === me ? <span className="text-you">{n}</span> : n,
              icon: <MapPin className={cn("size-3", n === me && "text-you")} />,
            }))
          : [{ id: `${id}-none`, title: <span className="text-muted-foreground">No places named</span> }],
        moreCount: a.more_named || undefined,
      };
      return [
        [...settled, row],
        { ...f, answers: f.answers + 1, expected: a.of, namedYou: f.namedYou + (a.named_target ? 1 : 0), rivals, sites, latest: a.quote ? a : f.latest },
      ];
    }
  }
  if (e.step === "done" || !e.message) return [settled, f];
  return [[...settled, step(e.message)], f];
}

export function Checking({ run, onDone, onFail }: { run: CheckRun; onDone: (d: DashboardData) => void; onFail: (msg: string) => void }) {
  const [items, setItems] = useState<AgentActivityItem[]>([]);
  const [findings, setFindings] = useState<Findings>(() => emptyFindings(run.business));
  const [runId, setRunId] = useState<string>();
  const [asking, setAsking] = useState<ApprovalCardStatus>("pending");
  const [askError, setAskError] = useState("");
  const [status, setStatus] = useState<"working" | "complete">("working");
  const [elapsed, setElapsed] = useState(0);
  const state = useRef({ items: [] as AgentActivityItem[], findings: emptyFindings(run.business) });

  useEffect(() => {
    const started = performance.now();
    const tick = window.setInterval(() => setElapsed((performance.now() - started) / 1000), 1000);
    let cancelled = false;
    const onEvent = (e: ProgressEvent) => {
      if (cancelled) return;
      const [nextItems, nextFindings] = apply(state.current.items, state.current.findings, e);
      if (nextFindings.question !== state.current.findings.question) setAsking("pending");
      state.current = { items: nextItems, findings: nextFindings };
      setItems(nextItems);
      setFindings(nextFindings);
    };
    (async () => {
      try {
        // A full audit collects new data, so it always asks AI fresh (a quick check may reuse cached answers).
        const { run_id } = await startRun(run.business, { website: run.website, sample: run.sample, mode: run.mode, fresh: run.mode === "full", profile: run.profile });
        setRunId(run_id);
        const data = await followRun(run_id, onEvent);
        if (cancelled) return;
        window.clearInterval(tick);
        setElapsed((performance.now() - started) / 1000);
        setItems((all) => all.map((it) => (it.type === "step" ? { ...it, status: "complete" } : it)));
        setStatus("complete");
        window.setTimeout(() => !cancelled && onDone(data), 1600);
      } catch (err) {
        window.clearInterval(tick);
        if (!cancelled) onFail(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      window.clearInterval(tick);
    };
    // One run per mount: App remounts this screen for a new check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = async (questionId: string, value: string | undefined) => {
    if (!runId || !value) return;
    setAsking("submitting");
    setAskError("");
    try {
      await answerQuestion(runId, questionId, value);
    } catch (err) {
      setAsking("pending");
      setAskError(err instanceof Error ? err.message : String(err));
    }
  };

  const q = findings.question;
  const full = run.mode === "full";
  return (
    <main className="checking live">
      <header className="ck-h">
        <h1>Checking {findings.me}</h1>
        <p className="hero-sub">
          {full
            ? "Full audit: all 50 guest questions on Google AI Mode and ChatGPT, three times each. About 8 minutes; findings show up as they come in."
            : "We're asking Google AI Mode what guests near you ask. Findings show up as they come in."}
        </p>
      </header>
      <div className="ck-grid">
        <section className="rounded-[14px] border border-border bg-white px-4 py-3 text-sm" aria-label="What we're doing">
          {q && (
            <div className="ck-ask">
              <ApprovalCard
                key={q.id}
                status={asking}
                questions={[{ id: q.id, title: q.title, description: q.description, options: q.options, autoAdvance: false }]}
                submitLabel="Continue"
                onSubmit={(a) => void answer(q.id, a[q.id]?.selected[0])}
              />
              {askError && <p className="plan-warn">{askError}</p>}
            </div>
          )}
          <AgentActivity
            items={items}
            contentType="mixed"
            status={status}
            duration={elapsed}
            maxHeight={520}
            collapseOnComplete={false}
            activeLabel={
              <span>
                {findings.expected ? `Reading AI answers · ${findings.answers} of ${findings.expected}` : "Looking you up…"}
                <span className="ml-2 font-mono text-xs text-muted-foreground">{clock(elapsed)}</span>
              </span>
            }
            summary={`Checked ${findings.answers} answer${findings.answers === 1 ? "" : "s"} in ${clock(elapsed)}`}
            labels={{ searching: "Asking AI…", searched: "Asked AI", workingMixed: "Checking…" }}
          />
        </section>
        <FindingsPanel f={findings} me={findings.me} />
      </div>
    </main>
  );
}

function FindingsPanel({ f, me }: { f: Findings; me: string }) {
  const rivals = useMemo(() => [...f.rivals].sort((x, y) => y[1] - x[1]).slice(0, 4), [f.rivals]);
  const sites = useMemo(() => [...f.sites].sort((x, y) => y[1] - x[1]).slice(0, 6), [f.sites]);
  const max = rivals[0]?.[1] ?? 1;
  const pct = f.expected ? Math.min(100, (f.answers / f.expected) * 100) : 0;
  return (
    <aside className="finds" aria-label="Findings so far">
      <p className="eyebrow">Findings so far</p>
      <div className="fd-score">
        <b className="num">{f.namedYou}</b>
        <span>
          of <b className="num">{f.answers}</b> answers named {me}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-you transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>

      {f.facts.length > 0 && <FactsFound facts={f.facts} />}

      {rivals.length > 0 && (
        <div className="fd-sec">
          <h3 className="flex items-center gap-1.5"><Users className="size-3" /> Picked instead</h3>
          <ol className="fd-rank">
            {rivals.map(([n, c]) => (
              <li key={n}>
                <span>{n}</span>
                <i style={{ "--w": `${(c / max) * 100}%` } as CSSProperties} />
                <b className="num">{c}</b>
              </li>
            ))}
          </ol>
        </div>
      )}

      {sites.length > 0 && (
        <div className="fd-sec">
          <h3 className="flex items-center gap-1.5"><Globe className="size-3" /> Sites AI cites</h3>
          <div className="flex flex-wrap gap-x-3.5 gap-y-2">
            {sites.map(([d, c]) => (
              <span key={d} className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--ink-2)]">
                <span aria-hidden="true" className="grid size-4 place-items-center rounded bg-muted text-[10px] font-semibold">{d.charAt(0).toUpperCase()}</span>
                {d}
                <b className="font-normal text-muted-foreground">{c}</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {f.latest?.quote && (
        <div className="fd-sec">
          <h3 className="flex items-center gap-1.5"><Search className="size-3" /> Latest proof</h3>
          <blockquote className="fd-quote">“{highlight(f.latest.quote, f.latest.named, me)}”</blockquote>
          <p className="fine">
            {ENGINE[f.latest.engine] ?? f.latest.engine}, asked “{f.latest.query}”
          </p>
        </div>
      )}

      {f.screenshot && (
        <div className="fd-sec">
          <h3>Your homepage, as guests see it</h3>
          <figure className="browser">
            <figcaption>
              <i />
              <i />
              <i />
              <span>{hostOf(f.screenshot.url)}</span>
            </figcaption>
            <img src={f.screenshot.image} alt={`Screenshot of ${hostOf(f.screenshot.url)}`} />
          </figure>
        </div>
      )}
    </aside>
  );
}

/** What AI gets wrong about the business, the first wrong fact leading as a sentence. */
function FactsFound({ facts }: { facts: Fact[] }) {
  const wrong = facts.filter((x) => x.label !== "correct");
  const right = facts.length - wrong.length;
  return (
    <div className="fd-sec">
      <h3 className="flex items-center gap-1.5">
        <AlertTriangle className="size-3" /> What AI gets wrong
      </h3>
      {wrong.length ? (
        <>
          <p className="m-0 text-[15px] leading-snug font-medium text-destructive">{factSentence(wrong[0]!)}</p>
          {wrong.length > 1 && (
            <ul className="mt-2 mb-0 grid gap-1 pl-0 text-sm text-[var(--ink-2)]" style={{ listStyle: "none" }}>
              {wrong.slice(1).map((x) => (
                <li key={x.question_id}>{factSentence(x)}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="m-0 text-sm text-[var(--ink-2)]">Nothing wrong so far.</p>
      )}
      <p className="fine">
        {right} of {facts.length} facts checked are right
      </p>
    </div>
  );
}

/** Bold the business names inside a quoted sentence; the owner's own in their colour. */
function highlight(quote: string, names: string[], me: string): ReactNode[] {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return [quote];
  const re = new RegExp(`(${sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return quote.split(re).map((part, i) => {
    const hit = sorted.find((n) => n.toLowerCase() === part.toLowerCase());
    return hit ? (
      <b key={i} className={hit === me ? "me" : undefined}>
        {part}
      </b>
    ) : (
      part
    );
  });
}

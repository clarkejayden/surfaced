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
import { CompetitorMap } from "./CompetitorMap";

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
  /** The most recent answer, for the big answer card. */
  latestAny?: Answer;
  screenshot?: { url: string; image: string };
  /** Facts checked so far, in the order they came back. */
  facts: Fact[];
  /** The business as the check identified it (what AI answers name), at first what the owner typed. */
  me: string;
  /** The question the check is waiting on, asked by the agent that identifies the business. */
  question?: Question;
  /** How far the check has got (never goes back): finding you, rivals, your site, asking AI. */
  stage: number;
  /** The business as Google Maps lists it. */
  found?: Extract<Activity, { kind: "found" }>;
  map?: Extract<Activity, { kind: "map" }>;
  /** The latest thing the agent said while finding the business. */
  note?: string;
  /** When AI started being asked (ms since the check began), for the time left. */
  askedFrom?: number;
  reviews?: Extract<Activity, { kind: "reviews" }>;
  /** The questions written for this business, shown while it's being found. */
  questions?: Extract<Activity, { kind: "questions" }>;
  photos?: string[];
}

const emptyFindings = (me: string): Findings => ({ answers: 0, expected: 0, namedYou: 0, rivals: new Map(), sites: new Map(), facts: [], me, stage: 0 });

export const STAGES = ["Finding you", "Scanning nearby competitors", "Reading your Google reviews", "Looking at your photos", "Reading your website", "Asking AI what guests ask"];
const ASK = 5;
/** Reviews and photos are steps only when Google gave us some (they need a Places API key). */
const hasContent = (s: number, f: Findings) => (s === 2 ? !!f.reviews?.reviews.length : s === 3 ? !!f.photos?.length : true);
const at = (f: Findings, stage: number): Findings => (f.stage >= stage ? f : { ...f, stage });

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
function apply(items: AgentActivityItem[], f0: Findings, e: ProgressEvent, now = 0): [AgentActivityItem[], Findings] {
  const me = f0.me;
  const a0 = e.data as Activity | undefined;
  // Which stage this event belongs to (the screen's big picture moves forward only).
  let f = f0;
  if (a0?.kind === "found" || a0?.kind === "rivals" || a0?.kind === "map") f = at(f, 1);
  if (a0?.kind === "questions") f = { ...f, questions: a0 };
  if (a0?.kind === "reviews") f = at({ ...f, reviews: a0 }, 2);
  if (a0?.kind === "photos") f = at({ ...f, photos: a0.urls }, 3);
  if (a0?.kind === "page" || a0?.kind === "screenshot") f = at(f, 4);
  if (a0?.kind === "plan" || a0?.kind === "answer" || a0?.kind === "missed") f = at(f, ASK);
  if (a0?.kind === "plan") f = { ...f, askedFrom: now };
  if (a0?.kind === "map") f = { ...f, map: a0 };
  if (a0?.kind === "agent" && a0.action !== "read") f = { ...f, note: a0.text };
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
        { ...f, me: a.name, found: a },
      ];
    case "map":
      return [[...settled, step(`${a.rivals.length} rivals on the map around you`)], f];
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
        { ...f, answers: f.answers + 1, expected: a.of, namedYou: f.namedYou + (a.named_target ? 1 : 0), rivals, sites, latest: a.quote ? a : f.latest, latestAny: a },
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
  // The big picture moves on at most one step every few seconds, so each one can be seen:
  // the map step waits longer, since the map arrives a few seconds after the rivals.
  const [shown, setShown] = useState(0);
  const shownSince = useRef(performance.now());
  const shownRef = useRef(0);
  shownRef.current = shown;
  const mapSeen = useRef<number | null>(null);
  if (findings.map && mapSeen.current === null) mapSeen.current = performance.now();
  const questionsSeen = useRef<number | null>(null);
  if (findings.questions && questionsSeen.current === null) questionsSeen.current = performance.now();


  useEffect(() => {
    const started = performance.now();
    const tick = window.setInterval(() => setElapsed((performance.now() - started) / 1000), 1000);
    let cancelled = false;
    const onEvent = (e: ProgressEvent) => {
      if (cancelled) return;
      const [nextItems, nextFindings] = apply(state.current.items, state.current.findings, e, performance.now() - started);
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
        // A fast check (cached answers) arrives all at once: let the scan play through to an answer first.
        const ready = () => shownRef.current >= ASK && performance.now() - shownSince.current > 3500;
        const leave = performance.now() + 20_000;
        const wait = () => (cancelled ? undefined : ready() || performance.now() > leave ? window.setTimeout(() => !cancelled && onDone(data), 1600) : window.setTimeout(wait, 300));
        wait();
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

  useEffect(() => {
    if (findings.stage <= shown) return;
    const now = performance.now();
    let until = shownSince.current + 3500;
    // The questions written for the business stay up long enough to read.
    if (shown === 0 && questionsSeen.current !== null) until = Math.max(until, questionsSeen.current + 6500);
    // The map step: wait up to 9s for the map, and once it's there, leave it up for 4.5s.
    if (shown === 1) until = mapSeen.current === null ? shownSince.current + 9000 : Math.max(until, mapSeen.current + 4500);
    // The next step with something to show (reviews and photos are skipped when Google gave none).
    let next = shown + 1;
    while (next < findings.stage && !hasContent(next, findings)) next++;
    const t = window.setTimeout(() => {
      shownSince.current = performance.now();
      setShown(next);
    }, Math.max(0, until - now));
    return () => window.clearTimeout(t);
  }, [findings, shown]);
  const view = { ...findings, stage: Math.min(shown, findings.stage) };

  const q = findings.question;
  const full = run.mode === "full";
  const left = timeLeft(findings, elapsed, full, status === "complete");
  return (
    <main className="checking live">
      <header className="scan-h">
        <ol className="scan-dots" aria-label="Steps">
          {STAGES.map((name, i) =>
            hasContent(i, findings) ? <li key={name} className={i < view.stage || status === "complete" ? "done" : i === view.stage ? "now" : ""} title={name} /> : null,
          )}
        </ol>
        <h1 className="scan-title">
          {status === "complete" ? (
            "Your results are ready"
          ) : q ? (
            "One question before we start"
          ) : view.stage === 0 && findings.questions ? (
            <Shimmer text={findings.questions.reused ? "Asking your questions again" : "Writing the questions guests ask"} />
          ) : (
            <Shimmer text={STAGES[view.stage]!} />
          )}
        </h1>
        <p className="scan-sub">
          Checking <b>{findings.me}</b>
          {left ? <span> · {left}</span> : null}
        </p>
      </header>

      <section className="scan-stage" aria-live="polite">
        {q ? (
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
        ) : (
          <Stage f={view} />
        )}
      </section>

      <div className="ck-grid">
        <details className="ck-steps rounded-[14px] border border-border bg-white px-4 py-3 text-sm">
          <summary>See every step</summary>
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
        </details>
        <FindingsPanel f={findings} me={findings.me} mapLate={!!findings.map && view.stage > 1} />
      </div>
      {full ? <p className="fine scan-foot">Full audit: all 50 guest questions on Google AI Mode and ChatGPT, three times each.</p> : null}
    </main>
  );
}

/** "About 40 seconds left": from how fast answers are coming in once AI is being asked; a rough guess before. */
function timeLeft(f: Findings, elapsed: number, full: boolean, done: boolean): string {
  if (done) return "";
  let secs: number;
  if (f.expected && f.answers && f.askedFrom !== undefined) {
    const per = (elapsed - f.askedFrom / 1000) / f.answers;
    secs = Math.max(5, Math.round(per * (f.expected - f.answers)) + 5);
  } else {
    secs = (full ? 480 : 75) - Math.round(elapsed);
  }
  if (secs < 10) return "a few seconds left";
  if (secs < 90) return `about ${Math.round(secs / 5) * 5} seconds left`;
  return `about ${Math.round(secs / 60)} minutes left`;
}

/** A label with a light sweeping across it while that step runs. */
function Shimmer({ text }: { text: string }) {
  return (
    <span className="shimmer" key={text}>
      {text}
    </span>
  );
}

/** The big picture for the step the check is on. */
function Stage({ f }: { f: Findings }) {
  if (f.stage === 0 && f.questions) {
    return (
      <div className="stage-questions">
        <p className="fine">
          {f.questions.reused
            ? "The same questions as your earlier checks, so this one compares with them:"
            : `The questions guests ask about places like yours${f.questions.area ? ` in ${f.questions.area}` : ""}, written for you:`}
        </p>
        <ol>
          {f.questions.items.map((q, i) => (
            <li key={q} style={{ animationDelay: `${i * 280}ms` }}>
              “{q}”
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (f.stage === 0) {
    return (
      <div className="stage-find">
        <span className="stage-orb" aria-hidden="true" />
        <p>{f.note ?? "Looking you up on Google Maps…"}</p>
      </div>
    );
  }
  if (f.stage === 1) {
    return (
      <div className="stage-map">
        {f.map ? <CompetitorMap map={f.map} height={380} /> : <div className="cmap cmap-wait" style={{ height: 380 }} />}
        {f.found && <ListingCard found={f.found} />}
      </div>
    );
  }
  if (f.stage === 2 && f.reviews) return <ReviewsStage r={f.reviews} />;
  if (f.stage === 3 && f.photos?.length) return <PhotosStage urls={f.photos} />;
  if (f.stage === 4) {
    return f.screenshot ? (
      <figure className="browser stage-site">
        <figcaption>
          <i />
          <i />
          <i />
          <span>{hostOf(f.screenshot.url)}</span>
        </figcaption>
        <img src={f.screenshot.image} alt={`Screenshot of ${hostOf(f.screenshot.url)}`} />
      </figure>
    ) : (
      <div className="stage-find">
        <span className="stage-orb" aria-hidden="true" />
        <p>Reading your website the way AI does…</p>
      </div>
    );
  }
  return <AnswerStage f={f} />;
}

/** Your Google reviews, one card after another (with the reviewer's name, as Google asks). */
function ReviewsStage({ r }: { r: Extract<Activity, { kind: "reviews" }> }) {
  return (
    <div className="stage-reviews">
      {r.reviews.slice(0, 3).map((x, i) => (
        <figure key={i} className="review-card" style={{ animationDelay: `${i * 900}ms` }}>
          <em className="stars" style={{ "--r": x.rating } as CSSProperties} aria-label={`${x.rating} stars`} />
          <blockquote>“{x.text.length > 220 ? `${x.text.slice(0, 220).trim()}…` : x.text}”</blockquote>
          <figcaption>
            {x.author_url ? (
              <a href={x.author_url} target="_blank" rel="noreferrer">
                {x.author}
              </a>
            ) : (
              x.author
            )}
            {x.when ? ` · ${x.when}` : ""}
          </figcaption>
        </figure>
      ))}
      <p className="fine">
        {r.sample ? "Made-up reviews for the sample · " : null}Reviews from{" "}
        {r.maps_url ? (
          <a href={r.maps_url} target="_blank" rel="noreferrer">
            Google
          </a>
        ) : (
          "Google"
        )}
        {r.rating ? ` · ${r.rating}★` : ""}
        {r.count ? ` from ${r.count.toLocaleString("en-US")} reviews` : ""}
      </p>
    </div>
  );
}

/** Your photos on Google, scattered like Owner's collage: one big, the rest around it. */
function PhotosStage({ urls }: { urls: string[] }) {
  return (
    <div className="stage-photos" aria-label="Your photos on Google">
      {urls.slice(0, 6).map((u, i) => (
        <img key={u} src={u} alt="" className={`ph ph${i}`} style={{ animationDelay: `${i * 180}ms` }} loading="eager" referrerPolicy="no-referrer" />
      ))}
    </div>
  );
}

function ListingCard({ found }: { found: Extract<Activity, { kind: "found" }> }) {
  return (
    <div className="listing-card">
      <b>{found.name}</b>
      {found.address && <span>{found.address.replace(/, United States$/, "")}</span>}
      <span className="listing-meta">
        {found.rating ? (
          <>
            <em className="stars" style={{ "--r": found.rating } as CSSProperties} aria-label={`${found.rating} stars`} /> {found.rating}
            {found.reviews ? ` (${found.reviews.toLocaleString("en-US")})` : ""}
          </>
        ) : null}
        {found.category ? <> · {found.category}</> : null}
      </span>
    </div>
  );
}

/** One AI answer at a time: the question, whether it named you, and who it named. */
function AnswerStage({ f }: { f: Findings }) {
  const a = f.latestAny;
  return (
    <div className="stage-ask">
      {a ? (
        <div className="answer-card" key={a.query}>
          <p className="answer-q">
            <span>{ENGINE[a.engine] ?? a.engine}</span>“{a.query}”
          </p>
          <span className={cn("answer-badge", a.named_target && "yes")}>{a.named_target ? "Named you" : "Didn't name you"}</span>
          <ol className="answer-named">
            {a.named.slice(0, 5).map((n, i) => (
              <li key={n} className={n === f.me ? "me" : undefined}>
                <b>{i + 1}</b> {n}
              </li>
            ))}
            {!a.named.length && <li className="none">No places named</li>}
          </ol>
        </div>
      ) : (
        <div className="stage-find">
          <span className="stage-orb" aria-hidden="true" />
          <p>Asking Google AI Mode the questions your guests ask…</p>
        </div>
      )}
      {f.expected > 0 && (
        <p className="answer-count">
          <b className="num">{f.namedYou}</b> of {f.answers} answers named you so far · {f.answers} of {f.expected} asked
        </p>
      )}
    </div>
  );
}

function FindingsPanel({ f, me, mapLate }: { f: Findings; me: string; mapLate?: boolean }) {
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

      {mapLate && f.map && (
        <div className="fd-sec">
          <h3 className="flex items-center gap-1.5"><MapPin className="size-3" /> Around you</h3>
          <CompetitorMap map={f.map} height={220} labels={3} />
        </div>
      )}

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

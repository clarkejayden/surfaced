/**
 * The results dashboard, in React. Same layout and classes as the HTML version
 * it replaces (styles.css): a thin icon rail, one search bar, a greeting with
 * the sentence that matters, calm tiles, then hairline tables. The answer sheet
 * now lists its sources with beUI Citations, so every answer carries its
 * evidence: the full text, the places shown, and the pages it cited.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AnswerView, DashboardData, FixView, Insight } from "../../src/pipeline/dashboard.js";
import { simulateChange } from "./api.js";
import { renderMarkdown } from "./md.js";
import { countTo, growBars, sheetIn, tactile } from "./motion.js";
import { mountPlan, type PlanVerdict } from "./plan-view.js";
import { cap, ENGINE, fixIcon, greeting, host, icon, initials, INSIGHT_ICON, signed } from "./shared.js";
import { type CitationItem, Citations } from "@/components/agents/citations";
import { ApplyDialog } from "./ApplyDialog";
import { ConfirmFacts } from "./ConfirmFacts";
import { Monitor } from "./Monitor";
import { Recheck } from "./Recheck";
import { ReportHeader } from "./ReportHeader";
import { copyForWebsite, PasteText } from "./PasteText";
import { WhyNoChange } from "./WhyNoChange";
import { AscendCard, FixSteps, Page, PageDots, type PageDef } from "./ReportPages";
import { createPortal } from "react-dom";

/** The app's line icons (shared.ts), as React. */
function Icon({ name, cls = "ic" }: { name: string; cls?: string }) {
  return <span className="contents" dangerouslySetInnerHTML={{ __html: icon(name, cls) }} />;
}

const RAIL: Array<[string, string, string]> = [
  ["top", "pie", "Overview"],
  ["fixes", "spark", "Simulate changes"],
  ["answers", "chat", "What AI says"],
  ["rank", "rank", "Who gets picked"],
  ["facts", "check", "Your facts"],
];

export function Dashboard({ d, onHome, onOpen }: { d: DashboardData; onHome: () => void; onOpen: (data: DashboardData) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<AnswerView | null>(null);
  const [plan, setPlan] = useState<PlanVerdict | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const [checks, setChecks] = useState(0);
  const [fixId, setFixId] = useState<string | undefined>(d.fixes?.[0]?.id);

  const v = d.visibility;
  const me = d.business.name;
  const top = d.ladder.find((l) => !l.is_target);
  const myPos = d.ladder.findIndex((l) => l.is_target) + 1;
  const wrong = d.accuracy?.items.filter((i) => i.label !== "correct") ?? [];
  const when = d.source === "sample" ? "Sample report" : new Date(d.generated_at).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  // One page per thing the report is for (ReportPages.tsx); pages without content are left out.
  const pages: PageDef[] = [
    { id: "p-overview", label: "Overview" },
    { id: "p-fix", label: "Fix it" },
    { id: "p-check", label: "Did it work?" },
    { id: "p-stand", label: "Where you stand" },
    { id: "p-answers", label: "What AI says" },
    { id: "p-rank", label: "Who gets picked" },
    ...(d.insights.length ? [{ id: "p-why", label: "Why others get picked" }] : []),
    ...(d.fact_draft || d.facts || d.accuracy ? [{ id: "p-facts", label: "Your facts" }] : []),
  ];
  useEffect(() => {
    document.body.className = "app";
    window.scrollTo({ top: 0 });
    growBars(".br-bar i");
    // Sections enter with their page (ReportPages: .rp-in), not one by one.
    tactile(".act, .tile, .seg button, .fix-opt, .sm-btn, .rail a, .rail-new, .next");
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        find.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div ref={root} className="contents">
      <Rail onNew={onHome} />
      <div className="canvas">
        <header className="topbar">
          <label className="find">
            <Icon name="spark" cls="ic xs" />
            <input
              ref={find}
              id="find"
              placeholder="Find a question, a place or a source…"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim()) document.getElementById("answers")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            />
            <kbd>⌘K</kbd>
          </label>
          <div className="top-r">
            {d.source === "sample" && <span className="badge">Sample data</span>}
            <span className="who" title={me}>
              {initials(me)}
            </span>
          </div>
        </header>

        <main className="home" id="top">
          <PageDots pages={pages} />
          <Page id="p-overview" pages={pages} eyebrow="Overview">
          <ReportHeader
            d={d}
            // The plan's verdict after its first sentence (which repeats the count the header already gives).
            extra={plan ? <span dangerouslySetInnerHTML={{ __html: plan.headline.replace(/^[^.]*\.\s*/, "") }} /> : null}
            eyebrow={
              <>
                {greeting()} · {cap(d.area)} · {when}
              </>
            }
            actions={
              <>
              <a className="act" href="#fixes"><Icon name="spark" cls="ic xs" /> Simulate changes</a>
              <a className="act" href="#answers">
                <Icon name="chat" cls="ic xs" /> Read the answers
              </a>
              <a className="act" href="#rank">
                <Icon name="rank" cls="ic xs" /> Compare with {top ? top.name : "rivals"}
              </a>
              {wrong.length > 0 && (
                <a className="act" href="#facts">
                  <Icon name="alert" cls="ic xs" /> Fix {wrong.length} wrong fact{wrong.length > 1 ? "s" : ""}
                </a>
              )}
              </>
            }
          />
          </Page>

          <Page id="p-fix" pages={pages} eyebrow="Fix it">
            <header className="block-h rp-h">
              <div>
                <h2>Make AI pick you more often</h2>
                <p>Changes to your homepage, tested before anything goes live.</p>
              </div>
            </header>
            <FixSteps />
            <AscendCard d={d} />
          <Fixes key={d.simulation_input ?? d.generated_at} d={d} selected={fixId} onSelect={setFixId} />
          <PlanSlot d={d} onPlan={setPlan} />
          </Page>

          <Page id="p-check" pages={pages} eyebrow="Did it work?">
          <Recheck d={d} onOpen={onOpen} onChecked={() => setChecks((n) => n + 1)} />

          <Monitor d={d} refresh={checks} />
          </Page>

          <Page id="p-stand" pages={pages} eyebrow="Where you stand">
          {d.source !== "sample" && (
            <header className="block-h stand-h">
              <div>
                <h2>Where you stand</h2>
                <p>What Google AI Mode and ChatGPT say today, before any change.</p>
              </div>
            </header>
          )}
          <section className="tiles">
            <Tile href="answers" label="Questions you appear in" value={<span className="num">{d.prompts.filter((p) => p.target.count > 0).length}</span>} sub={`of ${d.prompts.length} questions, in ${v.mention.count} of ${v.mention.of} answers`} cls="me" />
            <Tile href="rank" label="Most recommended nearby" value={top ? top.name : "–"} sub={top ? `in ${top.count} of ${top.of} answers` : ""} />
            <Tile href="rank" label="Your place nearby" value={myPos ? <span className="num">#{myPos}</span> : "–"} sub={`of ${d.ladder.length} places named`} />
            {v.engines.length === 1 ? (
              <Tile
                href="answers"
                label="Questions asked"
                value={<span className="num">{v.prompts}</span>}
                sub={`${v.runs_per_prompt > 1 ? `each ${v.runs_per_prompt} times, ` : ""}on ${ENGINE[v.engines[0]!]}`}
              />
            ) : (
              <Tile
                href="answers"
                label="By AI engine"
                value={v.engines.map((e, i) => (
                  <span key={e}>
                    {i > 0 && <span className="t-sep">/</span>}
                    <span className="num">{v.by_engine[e]?.count ?? 0}</span>
                  </span>
                ))}
                sub={v.engines.map((e) => `${ENGINE[e]} ${v.by_engine[e]?.count ?? 0} of ${v.by_engine[e]?.of ?? 0}`).join(" · ")}
              />
            )}
            <Tile href="answers" label="Linked your website" value={<span className="num">{v.citation.count}</span>} sub={`of ${v.citation.of} answers`} />
            {d.accuracy ? (
              <Tile
                href="facts"
                label="Facts AI gets right"
                value={<span className="num">{d.accuracy.correct}</span>}
                sub={`of ${d.accuracy.measured}${wrong.length ? ` · ${wrong.length} to fix` : ""}`}
                cls={wrong.length ? "warn" : ""}
              />
            ) : (
              <Tile href="facts" label="Facts AI gets right" value="Not checked" sub="Confirm your details to check them" />
            )}
          </section>
          </Page>

          <Page id="p-answers" pages={pages} eyebrow="What AI says">
            <Answers d={d} query={query} onOpen={setOpen} />
          </Page>

          <Page id="p-rank" pages={pages} eyebrow="Who gets picked">
            <Rank d={d} />
          </Page>

          {d.insights.length > 0 && (
            <Page id="p-why" pages={pages} eyebrow="Why others get picked">
            <section className="block">
              <header className="block-h">
                <div>
                  <h2>Why others get picked</h2>
                  <p>What we found in the answers and the pages AI read to write them.</p>
                </div>
              </header>
              <div className="list">
                {d.insights.map((i, n) => (
                  <Reason key={n} i={i} />
                ))}
              </div>
              {d.source !== "sample" && <WhyNoChange d={d} />}
            </section>
            </Page>
          )}

          {(d.fact_draft || d.facts || d.accuracy) && (
            <Page id="p-facts" pages={pages} eyebrow="Your facts">
          {d.fact_draft && !d.facts ? <ConfirmFacts d={d} onConfirmed={onOpen} /> : (d.facts || d.accuracy) && <Facts d={d} />}
            </Page>
          )}


          <footer className="foot">
            <span>{d.source === "sample" ? "Sample data: a made-up restaurant, run through the real scoring." : `Checked ${new Date(d.generated_at).toLocaleString()}.`}</span>
            <button className="link" id="how" onClick={() => setHowOpen((o) => !o)}>
              How we count
            </button>
          </footer>
          <p className="how-box" id="how-box" hidden={!howOpen}>
            We asked {v.engines.map((e) => ENGINE[e]).join(" and ")} {v.prompts} questions guests ask
            {v.runs_per_prompt > 1 ? `, ${v.runs_per_prompt} times each` : ""}, and counted the answers that name you.
            {v.rows.error ? ` ${v.rows.error} answers failed and aren't counted.` : ""} Facts are scored separately. Homepage edit predictions assume the simulator reads your homepage alongside frozen sources.
          </p>
        </main>
      </div>
      {open && <AnswerSheet a={open} d={d} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Tile({ href, label, value, sub, cls = "" }: { href: string; label: string; value: ReactNode; sub: string; cls?: string }) {
  return (
    <a className={`tile ${cls}`} href={`#${href}`}>
      <span className="t-l">{label}</span>
      <span className="t-v">{value}</span>
      <span className="t-s">{sub}</span>
    </a>
  );
}

/** The icon rail; highlights the section in view. */
function Rail({ onNew }: { onNew: () => void }) {
  const [on, setOn] = useState("top");
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setOn(e.target.id);
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    for (const [id] of RAIL) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);
  return (
    <aside className="rail">
      <a className="rail-logo" href="#top" title="Surfaced">
        <span className="mark">S</span>
      </a>
      <nav>
        {RAIL.map(([id, ic, label]) => (
          <a key={id} href={`#${id}`} className={on === id ? "on" : ""} title={label} aria-label={label}>
            <Icon name={ic} cls="ic sm" />
          </a>
        ))}
      </nav>
      <button
        className="rail-new"
        id="again"
        title="New check"
        aria-label="New check"
        onClick={() => {
          history.replaceState(null, "", location.pathname);
          onNew();
        }}
      >
        <Icon name="arrow" cls="ic sm" />
      </button>
    </aside>
  );
}

/** "Your plan" (plan-view.ts) renders into this element; its verdict comes back through onPlan. */
function PlanSlot({ d, onPlan }: { d: DashboardData; onPlan: (v: PlanVerdict) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) void mountPlan(ref.current, d, icon, onPlan).catch(() => undefined);
  }, [d, onPlan]);
  return <div id="plan-slot" ref={ref} />;
}

// What AI says: filterable, searchable; a row opens the full answer.
function Answers({ d, query, onOpen }: { d: DashboardData; query: string; onOpen: (a: AnswerView) => void }) {
  const [filter, setFilter] = useState<"all" | "you" | "not">("all");
  const [all, setAll] = useState(false);
  const me = d.business.name;
  const v = d.visibility;
  const q = query.trim().toLowerCase();
  const list = useMemo(
    () =>
      d.answers.filter(
        (a) =>
          (filter === "all" ? true : filter === "you" ? a.named_target : !a.named_target) &&
          (!q || `${a.prompt} ${a.named.join(" ")} ${a.citations.map((c) => c.url).join(" ")}`.toLowerCase().includes(q)),
      ),
    [d.answers, filter, q],
  );
  const shown = all || q ? list : list.slice(0, 8);
  return (
    <section className="block" id="answers">
      <header className="block-h">
        <div>
          <h2>What AI says</h2>
          <p>
            One answer for each question{v.runs_per_prompt > 1 ? ` (we asked each ${v.runs_per_prompt} times)` : ""}, word for word. Click one to read it in full.
          </p>
        </div>
        <div className="seg" role="tablist">
          {(
            [
              ["all", "All"],
              ["you", "Named you"],
              ["not", "Didn't"],
            ] as const
          ).map(([f, label]) => (
            <button
              key={f}
              className={filter === f ? "on" : ""}
              onClick={() => {
                setFilter(f);
                setAll(false);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      <div className="table" role="table">
        <div className="tr th" role="row">
          <span>Question</span>
          <span>Engine</span>
          <span>You</span>
          <span>Also recommended</span>
        </div>
        <div id="rows">
          {shown.length ? (
            shown.map((a, i) => {
              const also = a.named.filter((n) => n !== me);
              return (
                <button key={`${a.prompt_id}-${a.engine}-${a.run}-${i}`} className="tr" role="row" onClick={() => onOpen(a)}>
                  <span className="q">{a.prompt}</span>
                  <span className="eng">
                    <span className={`eng-dot ${a.engine}`} />
                    {ENGINE[a.engine]}
                  </span>
                  <span>{a.named_target ? <span className="pill yes">Named</span> : <span className="pill no">Not named</span>}</span>
                  <span className="also">
                    {also.length ? (
                      <>
                        {also.slice(0, 2).join(", ")}
                        {also.length > 2 && <span className="muted"> +{also.length - 2}</span>}
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </span>
                </button>
              );
            })
          ) : (
            <p className="empty">No answers match.</p>
          )}
        </div>
      </div>
      <p className="t-foot" id="rows-foot">
        {list.length > shown.length ? (
          <>
            Showing {shown.length} of {list.length} ·{" "}
            <button className="link" onClick={() => setAll(true)}>
              Show all
            </button>
          </>
        ) : (
          `${list.length} answer${list.length === 1 ? "" : "s"}`
        )}
      </p>
    </section>
  );
}

function Rank({ d }: { d: DashboardData }) {
  const max = Math.max(1, ...d.ladder.map((l) => l.count));
  const shown = d.ladder.slice(0, 7);
  const meRow = d.ladder.find((l) => l.is_target);
  const rows = shown.map((l, i) => ({ l, pos: i + 1 }));
  if (meRow && !shown.includes(meRow)) rows.push({ l: meRow, pos: d.ladder.indexOf(meRow) + 1 });
  return (
    <section className="block two" id="rank">
      <div>
        <header className="block-h">
          <div>
            <h2>Who gets picked</h2>
            <p>How often each place is named across all answers.</p>
          </div>
        </header>
        <div className="list" data-bars>
          {rows.map(({ l, pos }) => (
            <div key={l.business_id} className={`li bench ${l.is_target ? "me" : ""}`}>
              <span className="br-pos num">{pos}</span>
              <span className="br-name">
                {l.name}
                {l.is_target && (
                  <>
                    {" "}
                    <span className="you-tag">You</span>
                  </>
                )}
              </span>
              <span className="br-bar">
                <i style={{ width: `${Math.max(1.5, (l.count / max) * 100)}%` }} />
              </span>
              <span className="num">{l.count}</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <header className="block-h">
          <div>
            <h2>By what guests ask</h2>
            <p>Where you show up, and where you don't.</p>
          </div>
        </header>
        <div className="list">
          {d.by_intent.map((i) => (
            <div key={i.label} className={`li intent ${i.count === 0 ? "zero" : ""}`}>
              <span>{cap(i.label)}</span>
              <span className="dots">
                {Array.from({ length: i.of }, (_, k) => (
                  <i key={k} className={k < i.count ? "on" : ""} />
                ))}
              </span>
              <span className="num">
                {i.count} of {i.of}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Reason({ i }: { i: Insight }) {
  const ev = i.evidence?.[0];
  return (
    <div className="li reason">
      <span className="r-ic">
        <Icon name={INSIGHT_ICON[i.kind]} cls="ic sm" />
      </span>
      <div>
        <p className="r-t">{i.title}</p>
        <p className="r-w">{i.why}</p>
        {ev && (
          <p className="r-ev">
            {ev.quote ? `“${ev.quote.length > 120 ? `${ev.quote.slice(0, 117)}…` : ev.quote}” · ` : ""}
            <a href={ev.url} target="_blank" rel="noopener">
              {/* A page titled just "Website" or "Home" says nothing: show where it is instead. */}
              {ev.title && !/^(website|home( ?page)?|untitled|index)$/i.test(ev.title.trim()) ? ev.title : host(ev.url)}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}

function Facts({ d }: { d: DashboardData }) {
  const a = d.accuracy;
  const wrong = a?.items.filter((i) => i.label !== "correct") ?? [];
  const [confirmed, setConfirmed] = useState<Set<string>>(() => new Set(d.facts_by_owner ? (d.facts ?? []).map((f) => f.key) : []));
  return (
    <section id="facts" className="block">
      <header className="block-h">
        <div>
          <h2>Your facts</h2>
          <p>
            {a ? `AI gets ${a.correct} of ${a.measured} right. ` : ""}
            {d.facts_by_owner
              ? a
                ? "Checked against the facts you confirmed. "
                : "You've confirmed these. We couldn't ask AI about them just now; your next check will. "
              : "Confirm what's true and we'll check AI against it. "}
            Scored separately from being recommended.
          </p>
        </div>
      </header>
      {wrong.length > 0 && (
        <div className="table facts-t">
          <div className="tr th">
            <span>Issue</span>
            <span>AI says</span>
            <span>Actually</span>
            <span>Seen on</span>
          </div>
          {wrong.map((w, n) => (
            <div key={n} className="tr static">
              <span>
                <span className={`pill ${w.label === "missing_or_hedged" ? "no" : "bad"}`}>{w.label_text}</span>
              </span>
              <span>{w.said ? w.said : <span className="muted">Not sure</span>}</span>
              <span>
                <b>{w.truth}</b>
              </span>
              <span className="muted">
                {w.evidence ? (
                  <a href={w.evidence.url} target="_blank" rel="noopener" title={w.evidence.paragraph}>
                    {host(w.evidence.url)}
                  </a>
                ) : (
                  "–"
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {d.facts && (
        <div className="list facts-list">
          {d.facts.map((f) => (
            // Once the owner confirms a fact, the sources' disagreement is settled.
            <div key={f.key} className={`li fact ${f.disagree && !confirmed.has(f.key) ? "warn" : ""} ${confirmed.has(f.key) ? "confirmed" : ""}`}>
              <span className="f-k">{f.label}</span>
              <span className="f-v">
                {f.value}
                {f.disagree && !confirmed.has(f.key) && <small>Sources disagree: {f.sources.map((s) => `${s.source} ${s.value}`).join(" · ")}</small>}
              </span>
              <span className="f-act">
                {confirmed.has(f.key) ? (
                  <span className="f-ok">
                    <Icon name="check" cls="ic xs" /> Confirmed
                  </span>
                ) : (
                  <button className={`sm-btn ${f.disagree ? "dark" : ""}`} onClick={() => setConfirmed((c) => new Set(c).add(f.key))}>
                    {f.disagree ? "Confirm" : "Looks right"}
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Counts a number up when it changes (motion.ts countTo). */
function CountTo({ value, id }: { value: number; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const prev = useRef(value);
  useEffect(() => {
    if (ref.current) countTo(ref.current, prev.current, value);
    prev.current = value;
  }, [value]);
  return (
    <b className="num" id={id} ref={ref}>
      {prev.current}
    </b>
  );
}

type OwnResult = Extract<Awaited<ReturnType<typeof simulateChange>>, { ok: true }>["result"];

// Fixes and "test a change": pick a fix on the left, see its predicted effect and the text to paste.
function Fixes({ d, selected, onSelect }: { d: DashboardData; selected?: string; onSelect: (id: string) => void }) {
  const { name, address, category } = d.business;
  const list: FixView[] = [...(d.fixes ?? [])];
  if (!list.some(f => !f.what_if) && (address || category)) {
    const description = category ? `${name} is a ${category.toLowerCase()}` : name;
    list.push({ id: "introduction", title: "Identify your business on the homepage",
      why: "Put the business details from your audit in one sentence.", where: "Homepage introduction",
      text: address ? `${description} at ${address}.` : `${description}.` });
    if (address) list.push({ id: "location", title: "Answer a location question",
      why: "Give customers a direct answer using the address from the audit.", where: "Homepage FAQ",
      text: `Where is ${name}?\n${name} is located at ${address}.` });
  }
  const base = d.visibility.mention;
  const [own, setOwn] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; r: OwnResult } | null>(null);
  const [copied, setCopied] = useState(false);
  const [applying, setApplying] = useState<FixView | null>(null);
  const f = result ? undefined : list.find(x => x.id === selected) ?? list[0];
  const report = d.simulation_input ?? d.business.id;
  const storageKey = `surfaced:change-results:v2:${report}:${d.generated_at}`;
  type Trial = { title: string; text: string; r: OwnResult };
  const [trials, setTrials] = useState<Trial[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) ?? "[]"); } catch { return []; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(trials)); } catch { /* Storage is optional. */ }
  }, [storageKey, trials]);
  const unavailable = d.simulation_unavailable ?? (!d.simulation_input && (report !== "pastis" || d.source === "sample")
    ? "Start a fresh audit with your website to enable simulation for this business." : undefined);
  const candidates = list.filter(x => !x.what_if && x.text.trim().length <= 2000);
  const pending = candidates.filter(x => !trials.some(t => t.text === x.text.trim()));
  const leaders = trials.filter(t => t.r.lift_points !== null && t.r.lift_points > 0 &&
    t.r.before.of === t.r.questions * t.r.orders);
  const highest = Math.max(...leaders.map(t => t.r.lift_points!));
  const recommended = leaders.filter(t => t.r.lift_points === highest);
  const test = async (items: Array<{title: string; text: string}>) => {
    if (busy || unavailable || !items.length) return;
    if (items.some(x => !x.text.trim())) { setMsg("Enter the wording you want to test."); return; }
    setBusy(true);
    try {
      for (const [index, item] of items.entries()) {
        const text = item.text.trim();
        // Each test asks AI every question twice (with and without the change): 30–60s, so show it's still going.
        const label = `Testing ${index + 1} of ${items.length}: ${item.title}`;
        const started = Date.now();
        const show = () => {
          const s = Math.floor((Date.now() - started) / 1000);
          setMsg(`${label} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} (each test usually takes under a minute)`);
        };
        show();
        const tick = window.setInterval(show, 1000);
        const response = await simulateChange(report, text).finally(() => window.clearInterval(tick));
        if (!response.ok) { setMsg(response.message); return; }
        const trial = { title: item.title, text, r: response.result };
        setTrials(previous => [...previous.filter(t => t.text !== text), trial]);
        setResult(trial);
      }
      setMsg("");
    } finally { setBusy(false); }
  };

  return (
    <section id="fixes" className="block">
      <header className="block-h">
        <div>
          <h2>Simulate homepage changes</h2>
          <p>Compare your current homepage with each proposed edit using the same audit questions. Both simulations include your homepage.</p>
          {d.fact_draft && !d.facts && <p><a href="#facts">Confirm your facts to get tailored suggestions</a></p>}
          {pending.length > 0 && <button className="sm-btn dark" disabled={busy || !!unavailable} onClick={() => void test(pending)}>
            Test {pending.length} proposed {pending.length === 1 ? "change" : "changes"}
          </button>}
        </div>
      </header>
      {trials.length > 0 && <div className="sim-results">
        <h3>Simulation results</h3>
        <table><thead><tr><th>Change</th><th>Original homepage</th><th>Edited homepage</th><th>Difference</th></tr></thead>
          <tbody>{trials.map(t => <tr key={t.text}><td><button className="link" onClick={() => setResult(t)}>{t.title}</button></td>
            <td>{t.r.before.count} of {t.r.before.of}</td><td>{t.r.after.count} of {t.r.after.of}</td>
            <td>{t.r.lift_points === null ? "Insufficient data" : `${signed(t.r.lift_points)} pp`}</td></tr>)}</tbody></table>
        <p>{recommended.length ? `Recommended from completed tests: ${recommended.map(t => t.title).join(" and ")}. Highest simulated gain across all scheduled comparisons.` :
          "No tested edit has increased mentions with complete paired results yet."}</p>
      </div>}
      <div className="fix-wrap">
        <div className="fix-list" aria-label="Proposed homepage edits">
          {list.map((x) => (
            <button
              key={x.id}
              className={`fix-opt ${!result && x.id === f?.id ? "on" : ""}`}
              aria-pressed={!result && x.id === f?.id}
              onClick={() => {
                setResult(null);
                setCopied(false);
                onSelect(x.id);
              }}
            >
              <span className="fo-ic">
                <Icon name={fixIcon(x)} cls="ic sm" />
              </span>
              <span className="fo-t">
                {x.title}
                <small>{x.where}</small>
              </span>
              <span className={`fo-l ${x.real ? "real" : ""}`}>{x.lift_points !== undefined ? `${signed(x.lift_points)} pts` : x.what_if ? "What-if" : ""}</span>
            </button>
          ))}
          <div className="own">
            <label htmlFor="own">Or test your own change</label>
            <textarea id="own" rows={2} maxLength={2000} placeholder="e.g. Add to the website: “Kitchen open until midnight on Fridays and Saturdays.”" value={own} onChange={(e) => setOwn(e.target.value)} />
            <button className="sm-btn dark" id="own-go" disabled={busy || !!unavailable} onClick={() => void test([{title: own.trim().slice(0, 75), text: own}])}>
              Test with homepage included
            </button>
            <p className="fine" id="own-msg" role="status">
              {unavailable ?? msg}
            </p>
          </div>
        </div>
        <div className="fix-detail" id="fix-detail">
          {result ? (
            <OwnResultView text={result.text} r={result.r} />
          ) : f ? (
            <FixDetail
              d={d}
              f={f}
              base={base}
              copied={copied}
              onCopy={async () => {
                await copyForWebsite(f.text);
                setCopied(true);
              }}
              onTest={unavailable || busy ? undefined : () => {
                setOwn(f.text);
                void test([f]);
              }}
              onApply={() => setApplying(f)}
            />
          ) : null}
        </div>
      </div>
      {applying && <ApplyDialog d={d} f={applying} onClose={() => setApplying(null)} />}
    </section>
  );
}

function FixDetail({
  d,
  f,
  base,
  copied,
  onCopy,
  onTest,
  onApply,
}: {
  d: DashboardData;
  f: FixView;
  base: { count: number; of: number };
  copied: boolean;
  onCopy: () => void;
  onTest?: () => void;
  onApply: () => void;
}) {
  const s = d.simulation?.fix_id === f.id ? d.simulation : undefined;
  const after = s ? s.after.count : f.lift_points !== undefined ? Math.max(0, Math.min(base.of, Math.round(base.count + (f.lift_points / 100) * base.of))) : undefined;
  const before = s ? s.before : base;
  const of = s ? s.after.of : base.of;
  return (
    <>
      <p className="fd-why">{f.why}</p>
      {after !== undefined ? (
        <>
          <div className="fd-ba">
            <div>
              <span>Baseline</span>
              <b className="num">{before.count}</b>
              <small>of {of}</small>
            </div>
            <span className="fd-arrow">
              <Icon name="arrow" cls="ic sm" />
            </span>
            <div className="after">
              <span>With this change</span>
              <CountTo value={after} id="fd-after" />
              <small>of {of} · predicted</small>
            </div>
          </div>
          {f.range && (
            <p className="fine">
              Likely range {signed(f.range[0])} to {signed(f.range[1])} points{f.real ? "" : ", so it might not help"}.
            </p>
          )}
        </>
      ) : (
        <p className="fine">{f.what_if ? "A what-if: something to ask for, not something you can change directly." : ""}</p>
      )}
      <p className="fd-k">Where</p>
      <p className="fd-v">{f.where}</p>
      <p className="fd-k">Text to paste</p>
      <div className="paste">
        <PasteText text={f.text} />
        <button className="sm-btn" onClick={onCopy}>
          {copied ? (
            "Copied"
          ) : (
            <>
              <Icon name="copy" cls="ic xs" /> Copy
            </>
          )}
        </button>
      </div>
      <div className="fd-act">
        {!f.what_if && (
          <button className="sm-btn dark" onClick={onApply}>
            <Icon name="spark" cls="ic xs" /> Apply
          </button>
        )}
        {after === undefined && !f.what_if && onTest && (
          <button className="sm-btn" onClick={onTest}>
            Test with homepage included
          </button>
        )}
      </div>
    </>
  );
}

function OwnResultView({ text, r }: { text: string; r: OwnResult }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), []);
  return (
    <div ref={ref}>
      <p className="fd-k">Your change</p>
      <div className="paste">
        <p>{text}</p>
      </div>
      <div className="fd-ba" style={{ marginTop: 16 }}>
        <div>
          <span>Homepage today</span>
          <b className="num">{r.before.count}</b>
          <small>of {r.before.of} simulated answers</small>
        </div>
        <span className="fd-arrow">
          <Icon name="arrow" cls="ic sm" />
        </span>
        <div className="after">
          <span>With your change</span>
          <CountTo value={r.after.count} />
          <small>of {r.after.of} · predicted</small>
        </div>
      </div>
      <p className="fd-why" style={{ marginTop: 14 }}>
        {r.lift_points === null ? (
          "There are too few scorable simulated answers to compare mention rates."
        ) : (
          <>
            The predicted mention rate changes by{" "}
            <b>
              {r.lift_points === 0 ? "0" : signed(r.lift_points)} percentage point{Math.abs(r.lift_points) === 1 ? "" : "s"}
            </b>
            .
          </>
        )}
      </p>
      <p className="fine">
        {r.note}
        {r.failed ? ` ${r.failed} simulated answers failed and aren't counted.` : ""} These are simulated answers, so they won't match the real check above.
      </p>
    </div>
  );
}

/** One AI answer in full, with the places shown and its sources as beUI Citations. */
function AnswerSheet({ a, d, onClose }: { a: AnswerView; d: DashboardData; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const me = d.business.name;
  const others = d.ladder.filter((l) => !l.is_target).map((l) => l.name);
  const sources: CitationItem[] = a.citations.slice(0, 10).map((c, i) => ({ id: `src-${i}`, title: c.title ?? host(c.url), domain: host(c.url), url: c.url }));

  useEffect(() => {
    if (ref.current) sheetIn(ref.current);
    document.body.classList.add("locked");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("locked");
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Into <body>, so no section around it (transforms, overflow) can trap or clip the full-window sheet.
  return createPortal(
    <div className="sheet" id="sheet" ref={ref} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card" role="dialog" aria-modal="true">
        <button className="sheet-x" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <div id="sheet-body">
          <p className="s-k">
            <span className={`eng-dot ${a.engine}`} />
            {ENGINE[a.engine]} · {a.named_target ? <span className="pill yes">Named you</span> : <span className="pill no">Didn't name you</span>}
          </p>
          <h3 className="sheet-h">{a.prompt}</h3>
          {a.places?.length ? (
            <>
              <p className="s-k">Places Google showed with this answer</p>
              <div className="places">
                {a.places.map((n) => (
                  <span key={n} className={`place ${n === me ? "me" : ""}`}>
                    {n}
                  </span>
                ))}
              </div>
            </>
          ) : null}
          <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(a.text, { you: [me], others }) }} />
          {sources.length > 0 && <Citations citations={sources} defaultOpen title="Sources it used" className="mt-4 [&_a]:no-underline" />}
        </div>
      </div>
    </div>,
    document.body,
  );
}


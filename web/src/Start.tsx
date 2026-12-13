/**
 * The start page, in React. Same layout and classes as the HTML version it
 * replaces (styles.css): white, General Sans, hairlines, 10px tiles, lavender
 * for the next step and violet only for "you". Illustrations are unDraw (MIT),
 * recoloured to the brand palette.
 */
import { useEffect, useRef, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { getReport, lookup as findBusiness } from "./api.js";
import { Clarify, settled } from "./Clarify";
import type { Lookup } from "../../src/pipeline/lookup.js";
import type { CheckRun } from "./Checking";
import { growBars, reveal, tactile, wordsIn } from "./motion.js";
import { icon, pct } from "./shared.js";

function Icon({ name, cls = "ic" }: { name: string; cls?: string }) {
  return <span className="contents" dangerouslySetInnerHTML={{ __html: icon(name, cls) }} />;
}

/** Illustrations below the fold load lazily; the hero one loads first (it's the largest thing on screen). */
const Ill = ({ name, alt = "", eager = false }: { name: string; alt?: string; eager?: boolean }) => (
  <img className="ill" src={`/illustrations/${name}.svg`} alt={alt} decoding="async" {...(eager ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} />
);

/** The Surfaced wordmark: the S sits in its lavender tile (logo: web/public/media/surfaced.jpg). */
export function Brand() {
  return (
    <div className="brand">
      <span className="mark">S</span>urfaced
    </div>
  );
}

/** The site's top bar: the app's hairline bar, with the brand and, on the start page, links and one CTA. */
export function SiteBar({ links, onCta }: { links?: boolean; onCta?: () => void }) {
  return (
    <header className="site-bar">
      <div className="sb-in">
        <a className="sb-brand" href="/">
          <Brand />
        </a>
        {links && (
          <nav className="sb-links">
            <a href="#how">How it works</a>
            <a href="#preview">Sample results</a>
            <a href="?report=pastis">Real report: Pastis</a>
          </nav>
        )}
        {onCta && (
          <button className="pill-btn dark" id="nav-check" onClick={onCta}>
            Check my business
          </button>
        )}
      </div>
    </header>
  );
}

// Questions guests really ask (from the Pastis prompt set).
const ASKS = [
  "date night restaurants in the Meatpacking District",
  "cheap eats in the Meatpacking District open late",
  "restaurants for a group of 8 in the Meatpacking District",
  "quick lunch spots in the Meatpacking District",
  "bars in the Meatpacking District open late",
  "date night restaurants in the Meatpacking District quiet enough to talk",
  "restaurants for a group of 8 in the Meatpacking District that take reservations",
  "cheap eats in the Meatpacking District with vegetarian options",
];

const STEPS: Array<[string, string, string, string]> = [
  ["chat-with-ai", "01", "We ask what your guests ask.", "Dozens of real questions on Google AI Mode and ChatGPT, written for your neighbourhood."],
  ["detailed-answer", "02", "You see who gets picked, and why.", "Every answer, every place named, and the sources AI trusted over you."],
  ["business-shop", "03", "You fix it, and test before you ship.", "Correct wrong facts, then preview how a change to your site moves the answers."],
];

export function Start({ error, onCheck }: { error?: string; onCheck: (run: CheckRun) => void }) {
  const biz = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [business, setBusiness] = useState("");
  const [website, setWebsite] = useState("");
  const [full, setFull] = useState(false);
  const [preview, setPreview] = useState<DashboardData | null>(null);
  // The search step: looking it up, then (only if needed) clarifying questions.
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Lookup | null>(null);

  useEffect(() => {
    document.body.className = "site";
    wordsIn(document.querySelector(".s-hero h1"));
    reveal(".s-tag, .s-lead, .s-form, .s-meta, .s-hero-art, .s-preview .s-head, .window, .s-how .s-head, .s-steps, .s-for-art, .s-for-t, .s-cta-in");
    tactile(".pill-btn");
    // Fill the preview with the real Pastis report; keep the skeleton if it can't load.
    let live = true;
    getReport("pastis")
      .then((d) => live && setPreview(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const siteUrl = () => {
    const site = website.trim();
    return site ? (/^https?:\/\//.test(site) ? site : `https://${site}`) : undefined;
  };

  const focusForm = () => {
    form.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    biz.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <SiteBar links onCta={focusForm} />
      <main>
        <section className="s-hero">
          <div className="s-hero-t">
            <a className="s-tag" href="?report=pastis">
              <span>New</span>Real report: Pastis, 150 Google AI answers <Icon name="arrow" cls="ic xs" />
            </a>
            <h1>
              Be the place
              <br />
              AI recommends.
            </h1>
            <p className="s-lead">Guests now ask Google and ChatGPT where to eat. Surfaced shows what they hear about you, who gets picked instead, and what to change.</p>
            <form
              ref={form}
              id="start-form"
              className="s-form"
              autoComplete="off"
              onSubmit={async (e) => {
                e.preventDefault();
                const name = business.trim();
                if (!name || finding) return;
                setFinding(true);
                const l = await findBusiness(name);
                setFinding(false);
                const done = settled(l, siteUrl());
                if (done) onCheck({ ...done, mode: full ? "full" : "fast" });
                else setFound(l);
              }}
            >
              <label>
                <span>Your business</span>
                <input
                  ref={biz}
                  id="biz"
                  name="business"
                  placeholder="e.g. Pastis or Beat The Bomb"
                  required
                  value={business}
                  onChange={(e) => {
                    setBusiness(e.target.value);
                    setFound(null);
                  }}
                />
              </label>
              <label>
                <span>Website, optional</span>
                <input id="site" name="website" placeholder="yourplace.com" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>
              <button className="pill-btn lav" type="submit" disabled={finding}>
                {finding ? "Finding it…" : "Check my business"}
              </button>
            </form>
            {found && (
              <Clarify
                lookup={found}
                website={siteUrl()}
                onCancel={() => setFound(null)}
                onChoose={(c) => {
                  setFound(null);
                  onCheck({ ...c, mode: full ? "full" : "fast" });
                }}
              />
            )}
            {error && (
              <p className="s-error">
                <Icon name="alert" cls="ic sm" /> {error}
              </p>
            )}
            <p className="s-meta">Free · About two minutes · Nothing is published</p>
            <label className="s-full">
              <input type="checkbox" id="full" checked={full} onChange={(e) => setFull(e.target.checked)} />
              <span>
                <b>Full audit</b> · all 50 questions on Google AI Mode and ChatGPT, 3 runs each · about 8 minutes
              </span>
            </label>
          </div>
          <div className="s-hero-art">
            <Ill name="location-search" alt="Someone searching a map for a place to eat" eager />
          </div>
        </section>

        <section className="s-asks" aria-label="Questions guests ask">
          <div className="marquee">
            <div className="mq-track">
              {[...ASKS, ...ASKS].map((q, i) => (
                <span key={i} className="ask" aria-hidden={i >= ASKS.length || undefined}>
                  <Icon name="chat" cls="ic xs" />
                  {q}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="s-preview" id="preview">
          <div className="s-head">
            <p className="s-eyebrow">Sample results</p>
            <h2>One page. What AI says, who it picks, what to fix.</h2>
          </div>
          <a className="window" href="?report=pastis" aria-label="Open the real Pastis report">
            <div className="w-bar">
              <i />
              <i />
              <i />
              <span>surfaced · Pastis</span>
            </div>
            <div className="w-body" id="w-body">
              <Preview d={preview} />
            </div>
          </a>
          <p className="s-cap">
            Real data: 50 guest questions asked 3 times on Google AI Mode. <a href="?report=pastis">Open the full report</a>
          </p>
        </section>

        <section className="s-how" id="how">
          <div className="s-head">
            <p className="s-eyebrow">How it works</p>
            <h2>Three steps, about two minutes.</h2>
          </div>
          <div className="s-steps">
            {STEPS.map(([img, n, h, p]) => (
              <article key={n} className="s-step">
                <div className="s-art">
                  <Ill name={img} />
                </div>
                <span className="s-n">{n}</span>
                <h3>{h}</h3>
                <p>{p}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="s-for">
          <div className="s-for-art">
            <div className="fa a1">
              <Ill name="chef" />
            </div>
            <div className="fa a2">
              <Ill name="eating-together" />
            </div>
            <div className="fa a3">
              <Ill name="barista" />
            </div>
          </div>
          <div className="s-for-t">
            <p className="s-eyebrow">Built for restaurants and bars</p>
            <h2>You run the room. We watch what AI says about it.</h2>
            <ul className="s-list">
              <li>
                <Icon name="check" cls="ic sm" />
                <span>
                  <b>Plain answers.</b> How often you're recommended, in one sentence.
                </span>
              </li>
              <li>
                <Icon name="check" cls="ic sm" />
                <span>
                  <b>Your real rivals.</b> The places AI names instead of you, nearby.
                </span>
              </li>
              <li>
                <Icon name="check" cls="ic sm" />
                <span>
                  <b>Facts AI gets wrong.</b> Hours, prices, dress code, flagged for you to confirm.
                </span>
              </li>
            </ul>
          </div>
        </section>

        <section className="s-cta">
          <div className="s-cta-in">
            <div>
              <h2>Find out what AI tells your guests.</h2>
              <p>Free, about two minutes, nothing is published.</p>
            </div>
            <button className="pill-btn dark" id="closer-check" onClick={focusForm}>
              Check my business
            </button>
          </div>
        </section>
      </main>
      <footer className="s-foot">
        <Brand />
        <span>Made in New York for the Meatpacking District.</span>
        <span>
          Illustrations:{" "}
          <a href="https://undraw.co" rel="noopener">
            unDraw
          </a>{" "}
          (MIT)
        </span>
      </footer>
    </>
  );
}

/** The app in miniature: greeting sentence, three tiles, who gets picked. */
function Preview({ d }: { d: DashboardData | null }) {
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (d && bars.current) growBars(".w-bars b", bars.current.parentElement!);
  }, [d]);
  if (!d)
    return (
      <div className="w-skel">
        <i />
        <i />
        <div>
          <b />
          <b />
          <b />
        </div>
      </div>
    );
  const v = d.visibility.mention;
  const me = d.business.name;
  const ladder = d.ladder.slice(0, 5);
  const max = Math.max(1, ...ladder.map((l) => l.count));
  const top = d.ladder.find((l) => !l.is_target);
  const pos = d.ladder.findIndex((l) => l.is_target) + 1;
  return (
    <>
      <div className="w-rail">
        <span className="mark">S</span>
        {["pie", "chat", "rank", "check", "spark"].map((i, n) => (
          <span key={i} className={n ? "" : "on"}>
            <Icon name={i} cls="ic xs" />
          </span>
        ))}
      </div>
      <div className="w-main">
        <p className="w-hello">
          AI recommended <b>{me}</b> in {v.count} of {v.of} searches.{top ? ` ${top.name} was recommended in ${top.count}.` : ""}
        </p>
        <div className="w-tiles">
          <div className="w-tile me">
            <span>Recommended</span>
            <b>{pct(v)}</b>
            <small>
              {v.count} of {v.of}
            </small>
          </div>
          <div className="w-tile">
            <span>Most recommended nearby</span>
            <b>{top?.name ?? "–"}</b>
            <small>{top ? `${top.count} times` : ""}</small>
          </div>
          <div className="w-tile">
            <span>Your place nearby</span>
            <b>#{pos || "–"}</b>
            <small>of {d.ladder.length}</small>
          </div>
        </div>
        <div className="w-bars" ref={bars}>
          {ladder.map((l) => (
            <div key={l.business_id} className={l.is_target ? "me" : ""}>
              <span>{l.name}</span>
              <i>
                <b style={{ width: `${(l.count / max) * 100}%` }} />
              </i>
              <em>{l.count}</em>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * Apply one fix, grouped by where it lives. The website is published in one
 * click when it's a site Surfaced hosts (the demo restaurant); everywhere else
 * the owner gets the exact text to paste and a link to the place it goes. We
 * never log in to an owner's accounts from here.
 *
 * Nothing is published until the owner confirms every fact in the text is true.
 */
import { useEffect, useRef, useState } from "react";
import type { DashboardData, FixView } from "../../src/pipeline/dashboard.js";
import { type AppliedFix, getApplied, publishFix, undoFix } from "./api.js";
import { sheetIn } from "./motion.js";

interface Place {
  key: string;
  label: string;
  /** Where the owner pastes it, when we can't publish it ourselves. */
  link?: string;
  how: string;
}

const PLACES: Array<[RegExp, Place]> = [
  [/website|site|page/i, { key: "website", label: "Your website", how: "Add it to your homepage, near the top." }],
  [/google/i, { key: "google", label: "Google Business Profile", link: "https://business.google.com/", how: "Paste it into your profile's description, and update hours or attributes to match." }],
  [/yelp/i, { key: "yelp", label: "Yelp", link: "https://biz.yelp.com/", how: "Update your business details and hours to match." }],
  [/opentable/i, { key: "opentable", label: "OpenTable", link: "https://restaurant.opentable.com/", how: "Update your profile to match." }],
  [/resy/i, { key: "resy", label: "Resy", link: "https://os.resy.com/", how: "Update your venue details to match." }],
  [/outreach|email|send/i, { key: "outreach", label: "Email to send", how: "Copy it into an email from your own account." }],
];

/** The places a fix should go, from its "where" line. */
export function placesFor(f: FixView): Place[] {
  const found = PLACES.filter(([re]) => re.test(f.where)).map(([, p]) => p);
  return found.length ? found : [{ key: "other", label: f.where, how: "Paste it where your guests and AI will read it." }];
}

export function ApplyDialog({ d, f, onClose }: { d: DashboardData; f: FixView; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [live, setLive] = useState<AppliedFix | null>(null);
  const [page, setPage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const me = d.business.name;

  useEffect(() => {
    if (ref.current) sheetIn(ref.current);
    document.body.classList.add("locked");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    void getApplied(d.business.id).then((s) => {
      setCanPublish(s.can_publish);
      setPage(s.page);
      setLive(s.applied.find((a) => a.fix_id === f.id) ?? null);
    });
    return () => {
      document.body.classList.remove("locked");
      document.removeEventListener("keydown", onKey);
    };
  }, [d.business.id, f.id, onClose]);

  const copy = async (key: string) => {
    await navigator.clipboard.writeText(f.text).catch(() => undefined);
    setCopied(key);
  };
  const publish = async () => {
    setBusy(true);
    setError("");
    const r = await publishFix(d.business.id, { fix_id: f.id, title: f.title, text: f.text, confirmed });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setPage(r.page);
    setLive({ fix_id: f.id, title: f.title, text: f.text, applied_at: new Date().toISOString() });
  };
  const undo = async () => {
    setBusy(true);
    await undoFix(d.business.id, f.id);
    setBusy(false);
    setLive(null);
  };

  return (
    <div className="sheet" ref={ref} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card apply" role="dialog" aria-modal="true" aria-label={`Apply: ${f.title}`}>
        <button className="sheet-x" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <p className="s-k">Apply a fix</p>
        <h3 className="sheet-h">{f.title}</h3>

        <p className="fd-k">The text</p>
        <div className="paste">
          <p>{f.text}</p>
        </div>

        <label className="ap-confirm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>Every fact in this text is true for {me} today.</span>
        </label>

        <p className="fd-k">Where it goes</p>
        <ul className="ap-places">
          {placesFor(f).map((p) => (
            <li key={p.key}>
              <div>
                <b>{p.label}</b>
                <small>{p.key === "website" && canPublish ? "We host this site, so we can publish it for you." : p.how}</small>
              </div>
              {p.key === "website" && canPublish ? (
                live ? (
                  <span className="ap-live">
                    <span className="pill yes">Live</span>
                    <a href={page} target="_blank" rel="noopener">
                      View page
                    </a>
                    <button className="link" disabled={busy} onClick={() => void undo()}>
                      Undo
                    </button>
                  </span>
                ) : (
                  <button className="sm-btn dark" disabled={!confirmed || busy} onClick={() => void publish()} title={confirmed ? "" : "Confirm the facts first"}>
                    {busy ? "Publishing…" : "Publish"}
                  </button>
                )
              ) : (
                <span className="ap-live">
                  <button className="sm-btn" disabled={!confirmed} onClick={() => void copy(p.key)} title={confirmed ? "" : "Confirm the facts first"}>
                    {copied === p.key ? "Copied" : "Copy"}
                  </button>
                  {p.link && (
                    <a href={p.link} target="_blank" rel="noopener">
                      Open
                    </a>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="plan-warn">{error}</p>}

        {live ? (
          <p className="fine">
            Published {new Date(live.applied_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. AI picks up changes over days, not minutes:{" "}
            <a
              href="#recheck"
              onClick={() => {
                onClose();
              }}
            >
              re-check on real AI
            </a>{" "}
            to see what it did.
          </p>
        ) : (
          <p className="fine">
            {canPublish
              ? "Publishing adds this to the demo restaurant's homepage, which Surfaced hosts. You can undo it."
              : "We don't log in to your accounts. Copy the text, open each place, and paste it; then re-check on real AI."}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Apply one fix, grouped by where it lives.
 *
 * Website: plug and play through the Surfaced snippet. The owner pastes one
 * line into Wix, Squarespace or WordPress once; after that, Publish puts a fix
 * live and Undo takes it off, with no logins. "Preview on your site" shows the
 * real page (rendered via String) with the change applied by the snippet's own
 * code, so the preview is what goes live.
 *
 * Elsewhere (Google Business Profile, Yelp, …): the exact text to paste and a
 * link to the place it goes. We never log in to an owner's accounts here.
 * Nothing is published until the owner confirms every fact in the text.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardData, FixView } from "../../src/pipeline/dashboard.js";
import { DEMO_SITE, getBilling, getSite, installSite, previewPage, publishToSite, savedSite, type SiteInfo, startCheckout, unpublishFromSite } from "./api.js";
import { sheetIn } from "./motion.js";
import { ApplyAgent } from "./ApplyAgent";

interface Place {
  key: string;
  label: string;
  link?: string;
  how: string;
}

const PLACES: Array<[RegExp, Place]> = [
  [/website|site|page/i, { key: "website", label: "Your website", how: "" }],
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

/** Where to paste the one line, per website builder. */
const INSTALL_STEPS: Array<[string, string]> = [
  ["Wix", "Settings → Custom Code → Add Custom Code. Paste it, choose All pages and Head, then Apply."],
  ["Squarespace", "Settings → Advanced → Code Injection. Paste it into Header, then Save."],
  ["WordPress", "Install the free WPCode plugin → Code Snippets → Header & Footer. Paste it into Header, then Save."],
  ["Anything else", "Paste it just before </head> on every page."],
];

export function ApplyDialog({ d, f, onClose }: { d: DashboardData; f: FixView; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const me = d.business.name;
  const demo = d.business.id === DEMO_SITE.business_id;
  const [confirmed, setConfirmed] = useState(false);
  const [creds, setCreds] = useState(() => savedSite(d.business.id));
  const [site, setSite] = useState<SiteInfo | null>(null);
  const [installing, setInstalling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Publishing needs Pro: the upgrade button shows, with the monthly price. */
  const [upgrade, setUpgrade] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ loading: boolean; html?: string; error?: string } | null>(null);

  const live = site?.published.find((p) => p.id === f.id);
  /** The page this fix shows on: the demo page, where the snippet was seen, or the business's website. */
  const pageUrl = demo ? new URL(DEMO_SITE.page, location.origin).toString() : (site?.installed_on ?? d.business.website);

  const refresh = useCallback(async () => {
    if (creds) setSite(await getSite(creds.site_key));
  }, [creds]);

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
  useEffect(() => void refresh(), [refresh]);

  const copy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    setCopied(key);
  };
  const install = async () => {
    setError("");
    try {
      const s = await installSite(d.business.id, me);
      setCreds(savedSite(d.business.id));
      setSite(s);
      setInstalling(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const publish = async () => {
    if (!creds) return;
    setBusy(true);
    setError("");
    const r = await publishToSite(creds, { fix_id: f.id, title: f.title, text: f.text, confirmed });
    setBusy(false);
    if (!r.ok) {
      if (r.upgrade) setUpgrade((await getBilling(d.business.id))?.price ?? 0);
      return setError(r.error);
    }
    setUpgrade(null);
    setSite(r.site);
  };
  const undo = async () => {
    if (!creds) return;
    setBusy(true);
    await unpublishFromSite(creds, f.id);
    await refresh();
    setBusy(false);
  };
  const showPreview = async () => {
    if (!pageUrl) return;
    setPreview({ loading: true });
    const others = (site?.published ?? []).filter((p) => p.id !== f.id);
    const r = await previewPage(pageUrl, [...others, { id: f.id, title: f.title, text: f.text }]);
    setPreview(r.ok ? { loading: false, html: r.html } : { loading: false, error: r.error });
  };

  const snippetTag = site ? `<script async src="${site.snippet_src}"></script>` : "";

  return (
    <div className="sheet" ref={ref} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-card apply" role="dialog" aria-modal="true" aria-label={`Apply: ${f.title}`}>
        <button className="sheet-x" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <p className="s-k">Apply a fix</p>
        <h3 className="sheet-h">{f.title}</h3>

        <ApplyAgent d={d} f={f} onSnippet={() => void install()} />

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
          {placesFor(f).map((p) =>
            p.key === "website" ? (
              <li key={p.key} className="ap-web">
                <div className="ap-row">
                  <div>
                    <b>Your website</b>
                    <small>
                      {!creds
                        ? "Install Surfaced once and every fix after is one click. About a minute, on Wix, Squarespace or WordPress."
                        : site?.installed_on
                          ? `Installed on ${site.installed_on.replace(/^https?:\/\//, "")}.`
                          : demo
                            ? "Our demo restaurant's site, with Surfaced installed."
                            : "Installed in Surfaced. Waiting to see the snippet load on your site."}
                    </small>
                  </div>
                  <span className="ap-live">
                    {pageUrl && (
                      <button className="link" onClick={() => void showPreview()}>
                        Preview on your site
                      </button>
                    )}
                    {!creds ? (
                      <button className="sm-btn" onClick={() => void install()}>
                        Install once
                      </button>
                    ) : live ? (
                      <>
                        <span className="pill yes">Live</span>
                        {pageUrl && (
                          <a href={pageUrl} target="_blank" rel="noopener">
                            View page
                          </a>
                        )}
                        <button className="link" disabled={busy} onClick={() => void undo()}>
                          Undo
                        </button>
                      </>
                    ) : (
                      <button className="sm-btn dark" disabled={!confirmed || busy} onClick={() => void publish()} title={confirmed ? "" : "Confirm the facts first"}>
                        {busy ? "Publishing…" : "Publish"}
                      </button>
                    )}
                  </span>
                </div>

                {(installing || (creds && !demo && !site?.installed_on)) && site && (
                  <div className="ap-install">
                    <p className="fd-k">Paste this one line into your site, once</p>
                    <div className="paste">
                      <code>{snippetTag}</code>
                      <button className="sm-btn" onClick={() => void copy("snippet", snippetTag)}>
                        {copied === "snippet" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <dl className="ap-steps">
                      {INSTALL_STEPS.map(([name, how]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{how}</dd>
                        </div>
                      ))}
                    </dl>
                    <p className="fine">
                      {site.installed_on ? (
                        <>Installed on {site.installed_on.replace(/^https?:\/\//, "")}. You can publish now.</>
                      ) : (
                        <>
                          After you paste it, open your site once, then{" "}
                          <button className="link" onClick={() => void refresh()}>
                            check the installation
                          </button>
                          . You can publish before that; it shows up as soon as the line is on your site.
                        </>
                      )}
                    </p>
                  </div>
                )}
              </li>
            ) : (
              <li key={p.key}>
                <div className="ap-row">
                  <div>
                    <b>{p.label}</b>
                    <small>{p.how}</small>
                  </div>
                  <span className="ap-live">
                    <button className="sm-btn" disabled={!confirmed} onClick={() => void copy(p.key, f.text)} title={confirmed ? "" : "Confirm the facts first"}>
                      {copied === p.key ? "Copied" : "Copy"}
                    </button>
                    {p.link && (
                      <a href={p.link} target="_blank" rel="noopener">
                        Open
                      </a>
                    )}
                  </span>
                </div>
              </li>
            ),
          )}
        </ul>
        {error && <p className="plan-warn">{error}</p>}
        {upgrade !== null && (
          <p className="fine">
            <button
              className="sm-btn dark"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                startCheckout(d.business.id, me).catch((err) => {
                  setBusy(false);
                  setError(err instanceof Error ? err.message : String(err));
                });
              }}
            >
              {busy ? "Opening checkout…" : `Upgrade to Ascend${upgrade ? `: $${upgrade}/month` : ""}`}
            </button>{" "}
            Ascend publishes fixes for you and re-checks AI every week. Paid through Whop.
          </p>
        )}

        {preview && (
          <div className="ap-preview">
            <p className="fd-k">
              Your page with this change{" "}
              <button className="link" onClick={() => setPreview(null)}>
                Close preview
              </button>
            </p>
            {preview.loading ? (
              <p className="fine">Loading your page through String…</p>
            ) : preview.error ? (
              <p className="plan-warn">{preview.error}</p>
            ) : (
              <iframe title="Preview of your page with the change" sandbox="allow-scripts" srcDoc={preview.html} />
            )}
          </div>
        )}

        <p className="fine">
          {live
            ? `Published ${new Date(live.published_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. AI picks up changes over days, not minutes: re-check on real AI to see what it did.`
            : "Publishing adds this to your site through the Surfaced line, near the bottom of the page. Undo takes it off. We don't log in to your accounts."}
        </p>
      </div>
    </div>
  );
}

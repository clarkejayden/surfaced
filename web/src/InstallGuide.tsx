/**
 * Installing the Surfaced line, as a conversation instead of a code block.
 *
 * The agent looks at the owner's site to see what it's built with (and asks
 * only if it can't tell), walks them through their builder one step at a
 * time, with a Copy button at the step where they paste (they never have to
 * read the code), then opens their site in a real browser to check the line is
 * there, and says what to try if it isn't.
 */
import { useEffect, useRef, useState } from "react";
import { ApprovalCard } from "@/components/agents/approval-card";
import { ReasoningText } from "@/components/agents/loading-states/reasoning-text";
import type { SiteInfo } from "./api.js";

type Builder = "wix" | "squarespace" | "wordpress" | "shopify" | "webflow" | "code" | "other";
type Msg = { from: "agent" | "you"; text: string };

const NAMES: Record<Builder, string> = { wix: "Wix", squarespace: "Squarespace", wordpress: "WordPress", shopify: "Shopify", webflow: "Webflow", code: "custom code", other: "something else" };

interface Step {
  text: string;
  link?: { href: string; label: string };
  /** This is the step where they paste the line. */
  paste?: boolean;
}

function stepsFor(b: Builder, site?: string): Step[] {
  const origin = site ? site.replace(/\/+$/, "") : "";
  switch (b) {
    case "wix":
      return [
        { text: "Open your Wix dashboard and pick this site.", link: { href: "https://manage.wix.com/", label: "Open Wix" } },
        { text: "Go to Settings, then Custom Code (under Advanced), and click Add Custom Code." },
        { text: "Paste your Surfaced line into the box. Name it “Surfaced”, choose All pages, and Load code in Head.", paste: true },
        { text: "Click Apply, then Publish your site so the change goes live." },
      ];
    case "squarespace":
      return [
        { text: "Open Squarespace and go into this site.", link: { href: "https://account.squarespace.com/", label: "Open Squarespace" } },
        { text: "Go to Settings, then Advanced (Developer Tools on newer sites), then Code Injection." },
        { text: "Paste your Surfaced line into the Header box.", paste: true },
        { text: "Click Save." },
      ];
    case "wordpress":
      return [
        { text: "In your WordPress admin, go to Plugins, Add New, search for “WPCode” and install and activate it.", link: origin ? { href: `${origin}/wp-admin/plugin-install.php?s=WPCode&tab=search&type=term`, label: "Open WordPress" } : undefined },
        { text: "Go to Code Snippets, then Header & Footer." },
        { text: "Paste your Surfaced line into the Header box.", paste: true },
        { text: "Click Save Changes." },
      ];
    case "shopify":
      return [
        { text: "In Shopify, go to Online Store, Themes, then Edit code on your current theme." },
        { text: "Open layout/theme.liquid and paste your Surfaced line just before </head>.", paste: true },
        { text: "Click Save." },
      ];
    case "webflow":
      return [
        { text: "In Webflow, open this site's Site settings, then Custom code." },
        { text: "Paste your Surfaced line into Head code.", paste: true },
        { text: "Save, then Publish the site." },
      ];
    case "code":
      return [
        { text: "Easiest: use “Let the agent apply it” above and pick GitHub. The agent opens a pull request with the change, and you merge it. Or add the line yourself:" },
        { text: "Paste your Surfaced line into the <head> of your root layout (app/layout.tsx or pages/_document.tsx in Next.js, index.html elsewhere).", paste: true },
        { text: "Commit and deploy." },
      ];
    default:
      return [
        { text: "Send this to whoever looks after your website: “Please add this line to the <head> of every page.”" },
        { text: "Copy your Surfaced line and send it with that message.", paste: true },
      ];
  }
}

async function siteCheck(url: string, site_key?: string): Promise<{ loaded: boolean; builder: Builder | null; found: boolean }> {
  const r = await fetch("/api/site-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, site_key }) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body;
}

export function InstallGuide({ site, website, onInstalled }: { site: SiteInfo; website?: string; onInstalled: () => void }) {
  const tag = `<script async src="${site.snippet_src}"></script>`;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState<string>("");
  const [builder, setBuilder] = useState<Builder | null>(null);
  const [ask, setAsk] = useState<"builder" | "confirm" | null>(null);
  const [guess, setGuess] = useState<Builder | null>(null);
  const [step, setStep] = useState(0);
  const [copied, setCopied] = useState(false);
  const [phase, setPhase] = useState<"start" | "steps" | "checking" | "done" | "retry">("start");
  const started = useRef(false);
  const say = (text: string, from: Msg["from"] = "agent") => setMsgs((m) => [...m, { from, text }]);
  const host = website ? website.replace(/^https?:\/\//, "").replace(/\/.*$/, "") : "";

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    say("To publish with one click, your site needs one line of Surfaced code. I'll walk you through it. It takes about a minute, and you won't need to read any code.");
    if (!website) {
      setAsk("builder");
      return;
    }
    setBusy(`Looking at ${host} to see what it's built with…`);
    siteCheck(website, site.site_key)
      .then((r) => {
        setBusy("");
        if (r.found) {
          say(`Good news: Surfaced is already on ${host}. You can publish now.`);
          setPhase("done");
          onInstalled();
        } else if (r.builder && r.builder !== "other") {
          setGuess(r.builder);
          say(r.builder === "code" ? `${host} looks like custom code (a GitHub-style site).` : `${host} looks like it's built on ${NAMES[r.builder]}.`);
          setAsk("confirm");
        } else setAsk("builder");
      })
      .catch(() => {
        setBusy("");
        setAsk("builder");
      });
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (b: Builder) => {
    setAsk(null);
    setBuilder(b);
    say(b === "other" ? "Something else" : b === "code" ? "Custom code" : NAMES[b], "you");
    say(b === "other" ? "No problem. Whoever built your site can add it in a minute. Here's what to send them." : b === "code" ? "Here's how for a custom-code site. Tell me when each step is done." : `Here's how on ${NAMES[b]}. Tell me when each step is done.`);
    setStep(0);
    setPhase("steps");
  };

  const check = async () => {
    if (!website) {
      say("I've got it. Open your site once in your browser: the line reports itself to us, and this card turns to Installed.");
      setPhase("done");
      onInstalled();
      return;
    }
    setPhase("checking");
    say("I've added it", "you");
    setBusy(`Opening ${host} in a browser to look for the line…`);
    const r = await siteCheck(website, site.site_key).catch(() => ({ loaded: false, found: false, builder: null }));
    setBusy("");
    if (r.found) {
      say(`Found it on ${host}. You're set: every fix from now on publishes in one click, and Undo takes it off.`);
      setPhase("done");
      onInstalled();
    } else {
      say(
        !r.loaded
          ? `I couldn't open ${host} just now. Check the site is live, then try again.`
          : builder === "wix"
            ? "I don't see it yet. On Wix, the code only goes live after you Publish the site. Publish, wait a moment, then check again."
            : "I don't see it yet. Make sure you saved (and published, if your builder has a Publish button), then check again. Some sites take a minute to update.",
      );
      setPhase("retry");
    }
  };

  const steps = builder ? stepsFor(builder, website) : [];
  const s = steps[step];

  return (
    <div className="ig">
      <div className="ig-msgs">
        {msgs.map((m, i) => (
          <p key={i} className={`ig-msg ${m.from}`}>
            {m.text}
          </p>
        ))}
      </div>
      {busy && (
        <div className="why-live">
          <ReasoningText phrases={[busy]} variant="swap" />
        </div>
      )}

      {ask === "confirm" && guess && (
        <ApprovalCard
          status="pending"
          questions={[{ id: "c", title: guess === "code" ? "Is your site custom code?" : `Is your site on ${NAMES[guess]}?`, options: [{ value: "yes", label: guess === "code" ? "Yes, custom code" : `Yes, ${NAMES[guess]}` }, { value: "no", label: "No, something else" }], autoAdvance: false }]}
          submitLabel="Continue"
          onSubmit={(a) => (a.c?.selected[0] === "yes" ? choose(guess) : setAsk("builder"))}
        />
      )}
      {ask === "builder" && (
        <ApprovalCard
          status="pending"
          questions={[
            {
              id: "b",
              title: "What's your website built with?",
              description: "If you're not sure, pick Something else and I'll tell you what to send whoever made it.",
              options: (["wix", "squarespace", "wordpress", "shopify", "webflow", "code", "other"] as Builder[]).map((b) => ({ value: b, label: b === "other" ? "Something else or not sure" : b === "code" ? "Custom code (GitHub, Vercel, Netlify)" : NAMES[b] })),
              autoAdvance: false,
            },
          ]}
          submitLabel="Continue"
          onSubmit={(a) => choose((a.b?.selected[0] as Builder) ?? "other")}
        />
      )}

      {phase === "steps" && s && (
        <div className="ig-step">
          <p className="ig-n">
            Step {step + 1} of {steps.length}
          </p>
          <p>{s.text}</p>
          <div className="ig-actions">
            {s.paste && (
              <button
                className="sm-btn dark"
                onClick={() => {
                  void navigator.clipboard.writeText(tag).catch(() => undefined);
                  setCopied(true);
                }}
              >
                {copied ? "Copied your Surfaced line" : "Copy your Surfaced line"}
              </button>
            )}
            {s.link && (
              <a className="sm-btn" href={s.link.href} target="_blank" rel="noopener">
                {s.link.label}
              </a>
            )}
            {step < steps.length - 1 ? (
              <button className="sm-btn" onClick={() => setStep(step + 1)}>
                Done, next
              </button>
            ) : (
              <button className="sm-btn" onClick={() => void check()}>
                {builder === "other" ? "Sent, check it later" : "I've added it: check for me"}
              </button>
            )}
          </div>
        </div>
      )}
      {phase === "retry" && (
        <div className="ig-actions">
          <button className="sm-btn dark" onClick={() => void check()}>
            Check again
          </button>
          <button className="link" onClick={() => setPhase("steps")}>
            Show the steps again
          </button>
        </div>
      )}
    </div>
  );
}

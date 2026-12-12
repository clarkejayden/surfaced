/**
 * The app's screens. The checking screen is React (beUI Agent Activity); the
 * start page and the results are still the HTML-string renderers in
 * legacy.ts, mounted into a div React owns until they're ported.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { getReport, getSample } from "./api.js";
import { Checking, type CheckRun } from "./Checking";
import { intro, type Nav, renderDashboard, renderStart } from "./legacy.js";

type Screen =
  | { kind: "loading" }
  | { kind: "start"; error?: string }
  | { kind: "checking"; run: CheckRun; key: number }
  | { kind: "dashboard"; data: DashboardData };

/** Mount a legacy renderer into an element React owns. */
function Legacy({ render }: { render: (el: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) render(ref.current);
  }, [render]);
  return <div ref={ref} />;
}

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });

  const nav: Nav = {
    check: (run) => {
      document.body.className = "site";
      window.scrollTo(0, 0);
      setScreen({ kind: "checking", run, key: Date.now() });
    },
    home: (error) => setScreen({ kind: "start", error }),
  };
  const navRef = useRef(nav);
  navRef.current = nav;
  const to: Nav = { check: (r) => navRef.current.check(r), home: (e) => navRef.current.home(e) };

  // First screen from the URL: ?report=<id>, ?sample, or the start page.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const fail = (e: unknown) => setScreen({ kind: "start", error: e instanceof Error ? e.message : String(e) });
    const report = params.get("report");
    if (report) getReport(report).then((data) => setScreen({ kind: "dashboard", data }), fail);
    else if (params.has("sample")) getSample().then((data) => setScreen({ kind: "dashboard", data }), fail);
    else {
      setScreen({ kind: "start" });
      // The logo reveal is an intro only: once per visit (sessionStorage), over
      // the start page. Never shown again on "start over" or while checking.
      intro();
    }
  }, []);

  const start = useCallback((el: HTMLElement) => renderStart(el, to, screen.kind === "start" ? screen.error : undefined), [screen]);
  const dashboard = useCallback((el: HTMLElement) => screen.kind === "dashboard" && renderDashboard(el, to, screen.data), [screen]);

  switch (screen.kind) {
    case "loading":
      return null;
    case "start":
      return <Legacy render={start} />;
    case "dashboard":
      return <Legacy render={dashboard} />;
    case "checking":
      return (
        <>
          <SiteBar />
          <Checking
            key={screen.key}
            run={screen.run}
            onDone={(data) => {
              window.scrollTo(0, 0);
              setScreen({ kind: "dashboard", data });
            }}
            onFail={(error) => setScreen({ kind: "start", error })}
          />
        </>
      );
  }
}

/** The site's hairline top bar with the wordmark (legacy.ts siteBar, without links). */
function SiteBar() {
  return (
    <header className="site-bar">
      <div className="sb-in">
        <a className="sb-brand" href="/">
          <div className="brand">
            <span className="mark">S</span>urfaced
          </div>
        </a>
      </div>
    </header>
  );
}

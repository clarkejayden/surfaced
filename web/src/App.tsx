/**
 * The app's three screens, all React: the start page, the checking screen
 * (beUI Agent Activity) and the results dashboard.
 */
import { useEffect, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { getReport, getSample } from "./api.js";
import { Checking, type CheckRun } from "./Checking";
import { Dashboard } from "./Dashboard";
import { intro } from "./intro.js";
import { SiteBar, Start } from "./Start";

type Screen =
  | { kind: "loading" }
  | { kind: "start"; error?: string }
  | { kind: "checking"; run: CheckRun; key: number }
  | { kind: "dashboard"; data: DashboardData };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });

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

  const home = (error?: string) => {
    window.scrollTo(0, 0);
    setScreen({ kind: "start", error });
  };
  const check = (run: CheckRun) => {
    document.body.className = "site";
    window.scrollTo(0, 0);
    setScreen({ kind: "checking", run, key: Date.now() });
  };

  switch (screen.kind) {
    case "loading":
      return null;
    case "start":
      return <Start error={screen.error} onCheck={check} />;
    case "dashboard":
      return <Dashboard key={screen.data.generated_at} d={screen.data} onHome={() => home()} onOpen={(data) => setScreen({ kind: "dashboard", data })} />;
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
            onFail={(error) => home(error)}
          />
        </>
      );
  }
}

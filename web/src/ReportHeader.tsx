/**
 * The top of the report, Owner.com-style: a score ring (questions where AI
 * names you), one plain sentence, who AI picks more often than you as a
 * ranked list, and those places on the map around you. Everything comes from
 * the real answers on the report; nothing here is estimated.
 */
import type { CSSProperties, ReactNode } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { questionTally } from "../../src/plan/honesty.js";
import { CompetitorMap } from "./CompetitorMap";

/** How a share of questions reads to an owner. */
export function grade(named: number, of: number): { word: string; tone: "good" | "mid" | "low" } {
  const r = of ? named / of : 0;
  if (r >= 0.7) return { word: "Strong", tone: "good" };
  if (r >= 0.4) return { word: "Mixed", tone: "mid" };
  return { word: "Weak", tone: "low" };
}

function Ring({ named, of }: { named: number; of: number }) {
  const g = grade(named, of);
  const C = 2 * Math.PI * 52;
  return (
    <div className={`rh-ring ${g.tone}`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="52" className="rh-track" />
        {named > 0 && <circle cx="60" cy="60" r="52" className="rh-fill" style={{ strokeDasharray: `${C * (of ? named / of : 0)} ${C}` } as CSSProperties} />}
      </svg>
      <div className="rh-ring-c">
        <b className="num">
          {named}
          <small>/{of}</small>
        </b>
        <span>{g.word}</span>
      </div>
    </div>
  );
}

export function ReportHeader({ d, eyebrow, extra, actions }: { d: DashboardData; eyebrow: ReactNode; extra?: ReactNode; actions: ReactNode }) {
  const me = d.business.name;
  const q = questionTally(d.answers);
  const mine = d.ladder.find((l) => l.is_target);
  const myCount = mine?.count ?? 0;
  // Places AI names more often than you, best first.
  const ahead = d.ladder.filter((l) => !l.is_target && l.count > myCount);
  const shown = d.ladder.slice(0, 5);
  const myRank = d.ladder.findIndex((l) => l.is_target) + 1;
  const max = Math.max(1, ...d.ladder.map((l) => l.count));

  return (
    <section className="rh" id="top-score">
      <div className="rh-top">
        <Ring named={q.named} of={q.of} />
        <div className="rh-t">
          <p className="rh-eyebrow">{eyebrow}</p>
          <h1>
            AI recommends {me} for{" "}
            <span className="num">
              {q.named} of {q.of}
            </span>{" "}
            questions guests ask.
          </h1>
          <p className="rh-s">
            {ahead.length
              ? `${ahead.length === 1 ? `${ahead[0]!.name} is` : `${ahead.length} places are`} picked more often than you.`
              : d.ladder.length > 1
                ? "No place nearby is picked more often than you."
                : ""}{" "}
            {extra}
          </p>
          <div className="actions">{actions}</div>
        </div>
      </div>

      {d.ladder.length > 1 && (
        <div className={`rh-bottom ${d.map ? "with-map" : ""}`}>
          <div className="rh-rank" id="beating">
            <h2>{ahead.length ? `${ahead.length === 1 ? "1 place is" : `${ahead.length} places are`} beating you` : "Who AI picks"}</h2>
            <ol>
              {shown.map((l, i) => (
                <li key={l.business_id} className={l.is_target ? "me" : undefined}>
                  <span className="rh-pos">{i + 1}</span>
                  <span className="rh-name">{l.is_target ? `${l.name} (you)` : l.name}</span>
                  <i style={{ "--w": `${(l.count / max) * 100}%` } as CSSProperties} />
                  <b className="num">{l.count}</b>
                </li>
              ))}
              {myRank > shown.length && mine && (
                <li className="me">
                  <span className="rh-pos">{myRank}</span>
                  <span className="rh-name">{mine.name} (you)</span>
                  <i style={{ "--w": `${(mine.count / max) * 100}%` } as CSSProperties} />
                  <b className="num">{mine.count}</b>
                </li>
              )}
            </ol>
            <p className="fine">Answers naming each place, out of {mine?.of ?? d.visibility.mention.of}.</p>
          </div>
          {d.map && (
            <div className="rh-map">
              <CompetitorMap map={d.map} height={340} labels={10} highlight={d.ladder.filter((l) => !l.is_target).map((l) => l.name)} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Monitoring: Surfaced keeps checking what AI says and tells the owner what
 * changed. History is every check saved for this business; alerts compare the
 * latest check with the one before (src/pipeline/monitor.ts). Weekly checks run
 * Fridays at 9am New York time; for the demo the schedule is shown and "Check
 * now" runs a real re-check.
 */
import { useCallback, useEffect, useState } from "react";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { getMonitor, type MonitorInfo, setWatching } from "./api.js";

const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export function Monitor({ d, refresh }: { d: DashboardData; refresh: number }) {
  const [m, setM] = useState<MonitorInfo | null>(null);
  const me = d.business.name;
  const load = useCallback(() => void getMonitor(d.business.id).then(setM), [d.business.id]);
  useEffect(load, [load, refresh]);

  if (d.source === "sample") return null;
  const toggle = async () => {
    if (!m) return;
    setM({ ...m, watching: !m.watching });
    await setWatching(d.business.id, !m.watching);
  };

  return (
    <section className="block monitor" id="monitor">
      <header className="block-h">
        <div>
          <h2>{m?.watching ? `Watching ${me}` : `Watch ${me} every week`}</h2>
          <p>
            {m?.watching
              ? `Next check ${day(m.next_check)} at ${time(m.next_check)}. We ask AI again and tell you when a rival overtakes you, you drop out of a question, or AI gets a fact wrong.`
              : "Every Friday we ask AI again and tell you what changed: a rival overtaking you, a question you dropped out of, a fact AI gets wrong."}
          </p>
        </div>
        <div className="mo-act">
          <a className="link" href="#recheck">
            Check now
          </a>
          <button className={`sm-btn ${m?.watching ? "" : "dark"}`} onClick={() => void toggle()} disabled={!m}>
            {m?.watching ? "Stop weekly checks" : "Watch weekly"}
          </button>
        </div>
      </header>

      {m && <Trend points={m.points} />}

      {m && m.compared && (
        <div className="mo-alerts">
          <p className="fd-k">
            What changed since {day(m.compared.from)}, {time(m.compared.from)}
          </p>
          {m.alerts.length ? (
            <ul className="rc-list">
              {m.alerts.map((a, i) => (
                <li key={i} className={a.good ? "up" : "down"}>
                  {a.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fine">Nothing changed between your last two checks.</p>
          )}
        </div>
      )}
      {m && m.points.length < 2 && <p className="fine">Alerts start once there are two checks to compare. Run a re-check, or turn on weekly checks.</p>}
    </section>
  );
}

/** How many questions name you, check by check. */
function Trend({ points }: { points: MonitorInfo["points"] }) {
  const shown = points.filter((p) => p.rate !== null);
  if (!shown.length) return null;
  const w = 560;
  const h = 90;
  const x = (i: number) => (shown.length === 1 ? w / 2 : 24 + (i * (w - 48)) / (shown.length - 1));
  const y = (r: number) => h - 18 - r * (h - 34);
  const path = shown.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.rate!).toFixed(1)}`).join(" ");
  return (
    <figure className="mo-trend">
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Share of questions where AI names you, per check">
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} className="mo-axis" />
        <path d={path} className="mo-line" />
        {shown.map((p, i) => (
          <g key={p.key}>
            <circle cx={x(i)} cy={y(p.rate!)} r="4" className="mo-dot" />
            <text x={x(i)} y={y(p.rate!) - 9} textAnchor="middle" className="mo-val">
              {p.named}/{p.questions}
            </text>
          </g>
        ))}
      </svg>
      <figcaption>
        Questions where AI names you, over your last {shown.length} check{shown.length === 1 ? "" : "s"} ({day(shown[0]!.created_at)} to {day(shown.at(-1)!.created_at)})
      </figcaption>
    </figure>
  );
}

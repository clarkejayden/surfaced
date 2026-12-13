/**
 * Confirm your facts. Pre-filled from the business's Google listing and
 * website (src/accuracy/draft-live.ts); the owner fills in or corrects each
 * one and confirms. Then we ask AI the fact questions right away and show
 * what it gets wrong. Only confirmed facts are ever used to grade AI.
 */
import { useState } from "react";
import type { Address, DayHours, FactSheetDraft, Facts, ReservationChannel } from "../../src/accuracy/factsheet.js";
import type { DashboardData } from "../../src/pipeline/dashboard.js";

const DAYS: Array<[keyof Facts["hours"], string]> = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];
const CHANNELS: Array<[ReservationChannel, string]> = [
  ["resy", "Resy"],
  ["opentable", "OpenTable"],
  ["tock", "Tock"],
  ["sevenrooms", "SevenRooms"],
  ["phone", "Phone"],
  ["website", "Website"],
];
const SOURCE: Record<string, string> = { google_business_profile: "Google", own_site: "Your website", yelp: "Yelp", other: "Another site" };

const fmtPhone = (p?: string) => {
  const d = (p ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p ?? "");
};
const fmtAddress = (a?: Address) => (a ? [`${a.number} ${a.street}`, a.city, [a.region, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "");

/** "52 Gansevoort St, New York, NY 10014" -> Address. */
export function parseAddress(s: string): Address | null {
  const [first, city, rest] = s.split(",").map((x) => x.trim());
  const m = first?.match(/^(\d+[A-Za-z-]*)\s+(.+)$/);
  if (!m) return null;
  const rp = rest?.match(/^([A-Z]{2})\s*(\d{5})?$/);
  return { number: m[1]!, street: m[2]!, ...(city ? { city } : {}), ...(rp ? { region: rp[1], ...(rp[2] ? { postal_code: rp[2] } : {}) } : {}) };
}

type Hours = Record<keyof Facts["hours"], DayHours>;
const emptyHours = (): Hours => Object.fromEntries(DAYS.map(([d]) => [d, { closed: false, open: "", close: "" }])) as unknown as Hours;

export function ConfirmFacts({ d, onConfirmed }: { d: DashboardData; onConfirmed: (next: DashboardData) => void }) {
  const draft = d.fact_draft!;
  const v = <K extends keyof Facts>(k: K) => draft.fields[k]?.value as Facts[K] | undefined;
  const [address, setAddress] = useState(fmtAddress(v("address")));
  const [phone, setPhone] = useState(fmtPhone(v("phone")));
  const [hours, setHours] = useState<Hours>(() => ({ ...emptyHours(), ...(v("hours") ?? {}) }));
  const [price, setPrice] = useState<[string, string]>(() => {
    const p = v("price")?.typical_main_usd;
    return p ? [String(p[0]), String(p[1])] : ["", ""];
  });
  const [accepts, setAccepts] = useState<boolean | null>(v("reservations")?.accepts ?? null);
  const [channels, setChannels] = useState<ReservationChannel[]>(v("reservations")?.channels ?? []);
  const [vegetarian, setVegetarian] = useState<boolean | null>(v("menu")?.vegetarian_options ?? null);
  const [wheelchair, setWheelchair] = useState<boolean | null>(v("accessibility")?.wheelchair ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const from = (field: string) => {
    const f = draft.fields[field];
    if (!f?.readings.length) return <small className="cf-src muted">Not found: please fill in</small>;
    return (
      <small className={`cf-src ${f.disagreement ? "warn" : ""}`}>
        {f.disagreement ? "Sources disagree: " : "From "}
        {f.readings.map((r) => SOURCE[r.source] ?? r.source).join(", ")}
      </small>
    );
  };
  const yesNo = (value: boolean | null, set: (b: boolean) => void, name: string) => (
    <span className="cf-yn">
      {[true, false].map((b) => (
        <label key={String(b)}>
          <input type="radio" name={name} checked={value === b} onChange={() => set(b)} /> {b ? "Yes" : "No"}
        </label>
      ))}
    </span>
  );

  const submit = async () => {
    setError("");
    const addr = parseAddress(address);
    const lo = Number(price[0]);
    const hi = Number(price[1]);
    const missing = [
      !addr && "address (number and street)",
      phone.replace(/\D/g, "").length < 10 && "phone",
      DAYS.some(([day]) => !hours[day].closed && (!(hours[day] as { open: string }).open || !(hours[day] as { close: string }).close)) && "hours for every day",
      !(lo > 0 && hi >= lo) && "price range",
      accepts === null && "reservations",
      vegetarian === null && "vegetarian options",
      wheelchair === null && "wheelchair access",
    ].filter(Boolean);
    if (missing.length) return setError(`Please fill in: ${missing.join(", ")}.`);
    const facts: Facts = {
      address: addr!,
      phone: phone.replace(/\D/g, "").slice(-10),
      hours: Object.fromEntries(DAYS.map(([day]) => [day, hours[day].closed ? { closed: true } : hours[day]])) as Facts["hours"],
      price: { typical_main_usd: [lo, hi] },
      reservations: { accepts: accepts!, channels: accepts ? channels : [] },
      menu: { vegetarian_options: vegetarian! },
      accessibility: { wheelchair: wheelchair! },
    };
    setBusy(true);
    const r = await fetch(`/api/facts/${encodeURIComponent(d.business.id)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draft: draft as FactSheetDraft, facts }),
    });
    const body = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setError(body.error ?? `HTTP ${r.status}`);
    onConfirmed({ ...d, fact_draft: undefined, facts: body.facts, accuracy: body.accuracy, fixes: body.fixes ?? d.fixes, facts_by_owner: true });
  };

  return (
    <section id="facts" className="block confirm-facts">
      <header className="block-h">
        <div>
          <h2>Confirm your facts</h2>
          <p>
            We filled these in from your Google listing and website. Fix anything that's wrong and fill the gaps, then we'll check what AI tells guests
            about them. We only grade AI against facts you've confirmed.
          </p>
        </div>
      </header>

      <div className="cf-grid">
        <label className="cf-row">
          <span className="cf-k">Address{from("address")}</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="52 Gansevoort St, New York, NY 10014" />
        </label>
        <label className="cf-row">
          <span className="cf-k">Phone{from("phone")}</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(212) 555-0142" />
        </label>

        <div className="cf-row">
          <span className="cf-k">Hours{from("hours")}</span>
          <div className="cf-hours">
            {DAYS.map(([day, label]) => {
              const h = hours[day];
              return (
                <div key={day} className="cf-day">
                  <span>{label}</span>
                  <label className="cf-closed">
                    <input type="checkbox" checked={h.closed} onChange={(e) => setHours({ ...hours, [day]: e.target.checked ? { closed: true } : { closed: false, open: "", close: "" } })} /> Closed
                  </label>
                  {!h.closed && (
                    <>
                      <input type="time" aria-label={`${label} opens`} value={h.open} onChange={(e) => setHours({ ...hours, [day]: { ...h, open: e.target.value } })} />
                      <span className="muted">to</span>
                      <input type="time" aria-label={`${label} closes`} value={h.close} onChange={(e) => setHours({ ...hours, [day]: { ...h, close: e.target.value } })} />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="cf-row">
          <span className="cf-k">Typical main course{from("price")}</span>
          <span className="cf-price">
            $<input inputMode="numeric" aria-label="From" value={price[0]} onChange={(e) => setPrice([e.target.value, price[1]])} /> to $
            <input inputMode="numeric" aria-label="To" value={price[1]} onChange={(e) => setPrice([price[0], e.target.value])} />
          </span>
        </div>

        <div className="cf-row">
          <span className="cf-k">Reservations{from("reservations")}</span>
          <div>
            {yesNo(accepts, setAccepts, "accepts")}
            {accepts && (
              <span className="cf-ch">
                {CHANNELS.map(([c, label]) => (
                  <label key={c}>
                    <input type="checkbox" checked={channels.includes(c)} onChange={(e) => setChannels(e.target.checked ? [...channels, c] : channels.filter((x) => x !== c))} /> {label}
                  </label>
                ))}
              </span>
            )}
          </div>
        </div>

        <div className="cf-row">
          <span className="cf-k">Vegetarian options{from("menu")}</span>
          {yesNo(vegetarian, setVegetarian, "veg")}
        </div>
        <div className="cf-row">
          <span className="cf-k">Wheelchair access{from("accessibility")}</span>
          {yesNo(wheelchair, setWheelchair, "wheelchair")}
        </div>
      </div>

      {error && <p className="plan-warn">{error}</p>}
      <div className="cf-act">
        <button className="sm-btn dark" disabled={busy} onClick={() => void submit()}>
          {busy ? "Checking what AI says…" : "Confirm and get suggested edits"}
        </button>
        <span className="fine">{busy ? "Asking Google AI Mode 8 questions about you. About 20 seconds." : "Takes about 20 seconds: we ask AI 8 questions about you."}</span>
      </div>
    </section>
  );
}

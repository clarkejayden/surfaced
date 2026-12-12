"""Generic GEO field experiment: register -> predict -> probe -> score -> report.

Nothing here knows about Quad. A site plugs in through an *adapter* (adapters/<name>.py)
that supplies three things:
  url(unit)        -> the page that represents the unit (event page, menu item, offer...)
  probes(unit)     -> the questions a real person would ask about that unit
  treated(unit)    -> the page text after the fix (for the simulator's "after" arm)
Everything else (randomisation, pre-registration, simulator predictions, scoring,
the effect estimate) is shared, so a restaurant's experiment is a new adapter + units file.

Commands (run from the experiment folder, e.g. experiments/quad-events-1):
  python ../geo_experiment.py register --adapter quad --seed 20261212
  python ../geo_experiment.py predict  --orders 2          # needs GEMINI_API_KEY
  python ../geo_experiment.py score    observations/*.json
  python ../geo_experiment.py report
"""
import argparse
import datetime as dt
import glob
import hashlib
import html
import importlib
import json
import os
import random
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
BRAND_RE_DEFAULT = r"\bquad\b|joinquad|join-quad"


def now() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def load(path, default=None):
    return json.load(open(path)) if os.path.exists(path) else default


def save(path, obj):
    json.dump(obj, open(path, "w"), indent=2, ensure_ascii=False)


def adapter(name):
    return importlib.import_module(f"adapters.{name}")


# ---------- register: stratified randomisation, frozen before anything ships ----------
def register(args):
    units = load("units.json")
    ad = adapter(args.adapter)
    rng = random.Random(args.seed)
    strata = {}
    for u in units:
        strata.setdefault((bool(u.get("unique_facts")), u.get("school", "")), []).append(u)
    assignment = {}
    for key in sorted(strata, key=str):
        group = sorted(strata[key], key=lambda u: u["id"])
        rng.shuffle(group)
        # alternate within each stratum so arms stay balanced on canary-ness and school
        start = rng.randint(0, 1)
        for i, u in enumerate(group):
            assignment[u["id"]] = "treatment" if (i + start) % 2 == 0 else "control"
    design = {
        "registered_at": now(),
        "adapter": args.adapter,
        "seed": args.seed,
        "units": [{**u, "url": ad.url(u), "probes": ad.probes(u), "arm": assignment[u["id"]]} for u in units],
        "outcomes": {
            "cited": "the site's domain appears among the answer's sources",
            "named": "the brand appears in the answer text (not just the source chip)",
            "unique_fact": "for units with unique_facts: the answer states a fact only the site has",
        },
        "checkpoints_hours": [0, 12, 24, 48],
        "primary": "unique_fact rate, treatment minus control, at 24 h, over units with unique facts",
        "brand_re": getattr(ad, "BRAND_RE", BRAND_RE_DEFAULT),
    }
    blob = json.dumps(design, sort_keys=True, ensure_ascii=False).encode()
    design["sha256"] = hashlib.sha256(blob).hexdigest()
    save("design.json", design)
    n_t = sum(1 for a in assignment.values() if a == "treatment")
    print(f"Registered {len(units)} units: {n_t} treatment, {len(units) - n_t} control. sha256 {design['sha256'][:12]}")


# ---------- predict: the simulator's answer step, per unit, per arm ----------
def page_text(raw: str) -> str:
    raw = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw)
    raw = re.sub(r"(?s)<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", html.unescape(raw)).strip()


def predict(args):
    import requests
    from google import genai
    from google.genai import types

    design = load("design.json")
    ad = adapter(design["adapter"])
    client = genai.Client()
    pools = load("pools.json", {})
    out = load("predictions.json", {"rows": []})
    done = {(r["unit"], r["probe"], r["arm"], r["order"]) for r in out["rows"]}
    today = dt.date.today().strftime("%A, %B %d, %Y")
    ua = {"User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"}
    for u in design["units"]:
        live = page_text(requests.get(u["url"], headers=ua, timeout=15).text)
        live = live.replace(ad.treated(u), " ")  # if the fix already shipped, the control arm is the page without it
        control = {"title": u["title"], "url": u["url"], "text": live[:6000]}
        treated = {**control, "text": ad.treated(u)}
        for p in u["probes"]:
            if p not in pools:
                r = client.models.generate_content(model=args.model, contents=p, config=types.GenerateContentConfig(
                    tools=[types.Tool(google_search=types.GoogleSearch())]))
                meta = r.candidates[0].grounding_metadata
                srcs = []
                for c in (meta.grounding_chunks or []) if meta else []:
                    w = getattr(c, "web", None)
                    if not w or len(srcs) >= 5:
                        continue
                    try:
                        t = page_text(requests.get(w.uri, headers=ua, timeout=12).text)
                    except requests.RequestException:
                        continue
                    if len(t) > 400 and "joinquad" not in t.lower():
                        srcs.append({"title": w.title, "text": t[:4000]})
                pools[p] = srcs
                save("pools.json", pools)
            for k in range(args.orders):
                rng = random.Random(f"{u['id']}|{p}|{k}")
                base = pools[p][:]
                rng.shuffle(base)
                pos = rng.randint(0, len(base))
                for arm, page in (("control", control), ("treatment", treated)):
                    if (u["id"], p, arm, k) in done:
                        continue
                    srcs = base[:pos] + [page] + base[pos:]
                    numbered = "\n\n".join(f"[{i+1}] {s['title']}\n{s['text']}" for i, s in enumerate(srcs))
                    instr = (f"You are Google AI Mode. Today is {today}. Answer using ONLY the numbered sources, "
                             "give dates, times and places where the sources state them, and cite like [2].")
                    r = client.models.generate_content(model=args.model, contents=f"{instr}\n\nSOURCES:\n{numbered}\n\nQUESTION: {p}",
                                                       config=types.GenerateContentConfig(temperature=1.0))
                    text = r.text or ""
                    out["rows"].append({"unit": u["id"], "probe": p, "arm": arm, "order": k,
                                        **score_text(text, f"[{pos+1}]" in text, u, design["brand_re"]), "text": text})
                    save("predictions.json", out)
        print(f"  predicted {u['title'][:50]}")
    out["recorded_at"] = now()
    out["model"] = args.model
    save("predictions.json", out)


# ---------- score: real answers (from the browser, String, or pasted) ----------
def score_text(text, cited, unit, brand_re):
    t = text.lower()
    facts = unit.get("unique_facts") or []
    return {
        "cited": bool(cited),
        "named": bool(re.search(brand_re, text, re.I)),
        "unique_fact": any(re.search(f, t) for f in facts) if facts else None,
    }


def score(args):
    design = load("design.json")
    units = {u["id"]: u for u in design["units"]}
    rows = load("observations.json", [])
    for path in args.files:
        for o in load(path):
            u = units[o["unit"]]
            cited = bool(re.search(design["brand_re"], " ".join(o.get("sources", [])), re.I))
            rows.append({**o, "arm": u["arm"], **score_text(o["text"], cited, u, design["brand_re"])})
    save("observations.json", rows)
    print(f"{len(rows)} scored observations")


# ---------- batches / ingest: real probes through the built-in browser ----------
def batches(args):
    """Write browser_batch action lists (navigate + scoring JS) for every probe, 9 probes per file."""
    import urllib.parse
    design = load("design.json")
    jobs = [{"k": f"{i}.{j}", "q": p, "f": u.get("unique_facts") or []}
            for i, u in enumerate(design["units"]) for j, p in enumerate(u["probes"])]
    os.makedirs(args.out, exist_ok=True)
    for b in range(0, len(jobs), 9):
        acts = []
        for job in jobs[b:b + 9]:
            acts.append({"name": "navigate", "input": {"url": "https://www.google.com/search?udm=50&q=" + urllib.parse.quote_plus(job["q"])}})
            js = ("await new Promise(r=>setTimeout(r,9000));const t=document.body.innerText;"
                  "const i=Math.max(0,t.indexOf('AI Mode reply'));const a=t.slice(i);"
                  f"const F={json.dumps(job['f'])};"
                  f"({{k:'{job['k']}',cited:/joinquad|join-quad/i.test(a),"
                  f"named:new RegExp({json.dumps(design['brand_re'])},'i').test(a.replace(/joinquad\\.ai|join-quad\\.com/gi,'')),"
                  "uf:F.length?F.some(f=>new RegExp(f,'i').test(a)):null,ex:a.slice(32,230).replace(/\\n/g,' ')})")
            acts.append({"name": "javascript_tool", "input": {"action": "javascript_exec", "text": js}})
        save(os.path.join(args.out, f"batch{b // 9 + 1}.json"), acts)
    print(f"{len(jobs)} probes in {(len(jobs) + 8) // 9} files under {args.out}")


def ingest(args):
    """Append browser results ({k, cited, named, uf, ex}) as observations for one checkpoint."""
    design = load("design.json")
    rows = load("observations.json", [])
    seen = {(r["unit"], r["probe"], r["checkpoint"]) for r in rows}
    added = 0
    for path in args.files:
        for x in load(path):
            i, j = map(int, x["k"].split("."))
            u = design["units"][i]
            key = (u["id"], u["probes"][j], args.checkpoint)
            if key in seen:
                continue
            seen.add(key)
            rows.append({"unit": u["id"], "probe": u["probes"][j], "arm": u["arm"], "checkpoint": args.checkpoint,
                         "probed_at": x.get("probed_at", now()), "cited": x["cited"], "named": x["named"],
                         "unique_fact": x["uf"], "excerpt": x.get("ex", "")})
            added += 1
    save("observations.json", rows)
    print(f"added {added} observations at {args.checkpoint} h ({len(rows)} total)")


def did(rows, key, h):
    """Per-unit change from the 0 h baseline to checkpoint h, treatment minus control (difference-in-differences)."""
    per = {}
    for r in rows:
        if r.get(key) is None or r["checkpoint"] not in (0, h):
            continue
        per.setdefault((r["arm"], r["unit"], r["checkpoint"]), []).append(r[key])
    deltas = {"treatment": [], "control": []}
    for (arm, unit, cp), v in per.items():
        if cp == h and (arm, unit, 0) in per:
            b = per[(arm, unit, 0)]
            deltas[arm].append(sum(v) / len(v) - sum(b) / len(b))
    if not deltas["treatment"] or not deltas["control"]:
        return None
    fake = [{"arm": a, "unit": i, key: d} for a, ds in deltas.items() for i, d in enumerate(ds)]
    return effect(fake, key)


# ---------- report: effect per checkpoint, real vs predicted ----------
def rate(rows, key):
    vals = [r[key] for r in rows if r.get(key) is not None]
    return (sum(vals), len(vals))


def effect(rows, key, n_boot=2000, seed=0):
    """Treatment minus control rate, with a unit-level bootstrap interval.

    Resamples units (not individual probe runs), since runs on one unit are correlated.
    """
    by_unit = {}
    for r in rows:
        if r.get(key) is not None:
            by_unit.setdefault((r["arm"], r["unit"]), []).append(r[key])
    arms = {a: [sum(v) / len(v) for (arm, _), v in by_unit.items() if arm == a] for a in ("treatment", "control")}
    if not arms["treatment"] or not arms["control"]:
        return None
    diff = sum(arms["treatment"]) / len(arms["treatment"]) - sum(arms["control"]) / len(arms["control"])
    rng = random.Random(seed)
    boots = []
    for _ in range(n_boot):
        t = [rng.choice(arms["treatment"]) for _ in arms["treatment"]]
        c = [rng.choice(arms["control"]) for _ in arms["control"]]
        boots.append(sum(t) / len(t) - sum(c) / len(c))
    boots.sort()
    return {"diff": diff, "lo": boots[int(0.025 * n_boot)], "hi": boots[int(0.975 * n_boot)],
            "n_units": {a: len(v) for a, v in arms.items()}}


def report(args):
    obs = load("observations.json", [])
    pred = load("predictions.json", {"rows": []})["rows"]
    lines = [f"# Report ({now()})", ""]
    for label, rows in [("Simulator (answer step, if read)", pred)] + \
            [(f"Real, {h} h", [r for r in obs if r.get("checkpoint") == h]) for h in sorted({r.get("checkpoint") for r in obs})]:
        if not rows:
            continue
        lines.append(f"## {label}")
        lines.append("| Outcome | Treatment | Control | Effect (95% CI, by unit) |")
        lines.append("| --- | --- | --- | --- |")
        for key in ("cited", "named", "unique_fact"):
            t = rate([r for r in rows if r["arm"] == "treatment"], key)
            c = rate([r for r in rows if r["arm"] == "control"], key)
            e = effect(rows, key)
            es = f"{e['diff']:+.0%} ({e['lo']:+.0%} to {e['hi']:+.0%})" if e else "n/a"
            lines.append(f"| {key} | {t[0]}/{t[1]} | {c[0]}/{c[1]} | {es} |")
        h = rows[0].get("checkpoint") if rows is not pred else None
        if h:
            lines.append("")
            lines.append(f"Change from baseline (0 h → {h} h), treatment minus control, per unit:")
            for key in ("cited", "unique_fact"):
                e = did(obs, key, h)
                lines.append(f"- {key}: " + (f"{e['diff']:+.0%} ({e['lo']:+.0%} to {e['hi']:+.0%}), units {e['n_units']}" if e else "n/a"))
        lines.append("")
    open("report.md", "w").write("\n".join(lines))
    print("\n".join(lines))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("register"); r.add_argument("--adapter", required=True); r.add_argument("--seed", type=int, required=True)
    p = sub.add_parser("predict"); p.add_argument("--orders", type=int, default=2)
    p.add_argument("--model", default=os.environ.get("GEMINI_MODEL", "gemini-3.8-flash"))
    s = sub.add_parser("score"); s.add_argument("files", nargs="+")
    sub.add_parser("report")
    b = sub.add_parser("batches"); b.add_argument("--out", required=True)
    g = sub.add_parser("ingest"); g.add_argument("--checkpoint", type=int, required=True); g.add_argument("files", nargs="+")
    args = ap.parse_args()
    {"register": register, "predict": predict, "score": score, "report": report, "batches": batches, "ingest": ingest}[args.cmd](args)


if __name__ == "__main__":
    main()

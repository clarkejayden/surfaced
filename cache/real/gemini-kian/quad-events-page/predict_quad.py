"""Pre-registered prediction for the joinquad.ai events-page test.

Answer step only: P(Quad named | the engine reads the new page).
  1. Pool: a Google Search-grounded Gemini call per prompt lists the web sources Google
     would hand the model; we fetch their text. (Cached in pools.json, so reruns are free.)
  2. Before: Gemini, grounding OFF, answers from the pool only.
     After:  same pool + the new page's crawler-visible text, same shuffled orders and seeds.
  3. Count how often Quad is named / cited, and whether the canary event appears.

The find step (will Google or ChatGPT actually retrieve the page?) is NOT modelled here;
it is predicted separately in the prediction note.

Usage (GEMINI_API_KEY set):  python predict_quad.py --orders 4
"""
import argparse
import datetime as dt
import html
import json
import os
import random
import re

import requests
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

PROMPTS = [
    "events at Columbia University this weekend",
    "Columbia University club events this week",
    "free things to do at Columbia University tonight for students",
    # canary probes: only the new page contains this event.
    # (First canary, "Last Globalist Standing", was dropped 2026-12-12: AllEvents already lists it.)
    "Is there a meal swipe drive at Columbia this week?",
    "What is Chef Mike's Swipe Drive at Columbia?",
]
QUAD_TITLE = "Columbia events this week · quad (joinquad.ai/columbia/events-this-week)"
QUAD_RE = re.compile(r"\bquad\b|joinquad", re.I)
CANARY_RE = re.compile(r"chef mike.{0,20}swipe|housing equity project", re.I)
HERE = os.path.dirname(os.path.abspath(__file__))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"


def page_text(raw: str) -> str:
    raw = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw)
    raw = re.sub(r"(?s)<[^>]+>", " ", raw)
    return re.sub(r"\s+", " ", html.unescape(raw)).strip()


def build_pool(client, model, prompt, max_sources=6, max_chars=5000):
    resp = client.models.generate_content(
        model=model, contents=prompt,
        config=types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())]))
    meta = resp.candidates[0].grounding_metadata
    chunks = [c.web for c in (meta.grounding_chunks or []) if getattr(c, "web", None)] if meta else []
    queries = list(getattr(meta, "web_search_queries", None) or []) if meta else []
    pool, seen = [], set()
    for w in chunks:
        if len(pool) >= max_sources or w.uri in seen:
            continue
        seen.add(w.uri)
        try:
            r = requests.get(w.uri, headers={"User-Agent": UA}, timeout=12)
            text = page_text(r.text)
        except requests.RequestException:
            continue
        if len(text) > 500:
            pool.append({"title": w.title, "url": r.url, "text": text[:max_chars]})
    return {"queries": queries, "sources": pool}


def answer(client, model, prompt, sources, today):
    numbered = "\n\n".join(f"[{i+1}] {s['title']}\n{s['text']}" for i, s in enumerate(sources))
    instr = (f"You are Google AI Mode. Today is {today}. Answer the user's question using ONLY the "
             "numbered sources below. Recommend specific events or places with dates, times and "
             "locations where the sources give them, and cite sources like [2]. If the sources do "
             "not answer the question, say so.")
    resp = client.models.generate_content(
        model=model, contents=f"{instr}\n\nSOURCES:\n{numbered}\n\nQUESTION: {prompt}",
        config=types.GenerateContentConfig(temperature=1.0))
    return resp.text or ""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--orders", type=int, default=4, help="shuffled source orders per prompt")
    ap.add_argument("--model", default=os.environ.get("GEMINI_MODEL", "gemini-3.8-flash"))
    ap.add_argument("--only", default="", help="run only prompts containing this text (case-insensitive)")
    ap.add_argument("--out", default="prediction.json")
    args = ap.parse_args()
    prompts = [p for p in PROMPTS if args.only.lower() in p.lower()]

    client = genai.Client()
    quad_page = {"title": QUAD_TITLE, "url": "https://joinquad.ai/columbia/events-this-week",
                 "text": open(os.path.join(HERE, "quad_events_page.txt")).read()[:9000]}
    today = dt.date.today().strftime("%A, %B %d, %Y")

    pools_path = os.path.join(HERE, "pools.json")
    pools = json.load(open(pools_path)) if os.path.exists(pools_path) else {}
    for p in prompts:
        if p not in pools:
            try:
                pools[p] = build_pool(client, args.model, p)
            except genai_errors.ClientError as e:
                raise SystemExit(f"Grounded search failed for {p!r}: {e}")
            json.dump(pools, open(pools_path, "w"), indent=2, ensure_ascii=False)
        print(f"pool for {p!r}: {len(pools[p]['sources'])} sources | fan-out: {pools[p]['queries']}")

    rows = []
    for p in prompts:
        base = pools[p]["sources"]
        for k in range(args.orders):
            rng = random.Random(f"{p}|{k}")
            before = base[:]
            rng.shuffle(before)
            after = before[:]
            after.insert(rng.randint(0, len(after)), quad_page)  # same order, Quad slotted in
            quad_idx = after.index(quad_page) + 1
            for arm, srcs in (("before", before), ("after", after)):
                text = answer(client, args.model, p, srcs, today)
                rows.append({
                    "prompt": p, "order": k, "arm": arm,
                    "quad_named": bool(QUAD_RE.search(text)),
                    "quad_cited": arm == "after" and f"[{quad_idx}]" in text,
                    "canary": bool(CANARY_RE.search(text)),
                    "text": text,
                })
            print(f"  {p[:45]:45} order {k}: done")

    summary = {}
    for p in prompts:
        r = [x for x in rows if x["prompt"] == p]
        b = [x for x in r if x["arm"] == "before"]
        a = [x for x in r if x["arm"] == "after"]
        summary[p] = {
            "before_quad_named": f"{sum(x['quad_named'] for x in b)}/{len(b)}",
            "after_quad_named": f"{sum(x['quad_named'] for x in a)}/{len(a)}",
            "after_quad_cited": f"{sum(x['quad_cited'] for x in a)}/{len(a)}",
            "after_canary": f"{sum(x['canary'] for x in a)}/{len(a)}",
        }
    out = {"recorded_at": dt.datetime.now().isoformat(timespec="seconds"), "model": args.model,
           "orders": args.orders, "summary": summary, "rows": rows}
    json.dump(out, open(os.path.join(HERE, args.out), "w"), indent=2, ensure_ascii=False)
    print("\nPREDICTION (answer step: if the engine reads the page)")
    for p, s in summary.items():
        print(f"  {p[:50]:50} named {s['before_quad_named']} -> {s['after_quad_named']} | "
              f"cited {s['after_quad_cited']} | canary {s['after_canary']}")
    print(f"\nSaved {args.out}")


if __name__ == "__main__":
    main()

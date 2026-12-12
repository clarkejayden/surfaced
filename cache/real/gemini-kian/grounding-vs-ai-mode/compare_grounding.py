"""Does Gemini + Google Search/Maps grounding name the same places as real AI Mode?

Usage:
    pip install google-genai
    export GEMINI_API_KEY=...            # never commit it
    python compare_grounding.py real_ai_mode_date_night.json --runs 3

Prints, per run: places Gemini named, the search queries it ran (fan-out, if
returned), the sources it used, and the overlap score against the real answer.
"""
import argparse
import json
import os
import re

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

VENUE = (40.7408, -74.0080)  # approx. 837 Washington St, Meatpacking District


def norm(name: str) -> str:
    """Lowercase, strip accents-ish and punctuation so 'Mēdüzā' ~ 'meduza'."""
    import unicodedata
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9 ]", "", s.lower()).strip()


SEARCH = types.Tool(google_search=types.GoogleSearch())
MAPS = types.Tool(google_maps=types.GoogleMaps())
LOC = types.ToolConfig(retrieval_config=types.RetrievalConfig(
    lat_lng=types.LatLng(latitude=VENUE[0], longitude=VENUE[1])))

# Tool setups to try, most AI Mode-like first. The first one the model accepts is reused.
SETUPS = [
    ("search+maps+location", [SEARCH, MAPS], LOC),
    ("maps+location", [MAPS], LOC),
    ("search+maps", [SEARCH, MAPS], None),
    ("search only", [SEARCH], None),
]
_chosen = None


def grounded_answer(client, model: str, prompt: str, maps: bool = True):
    global _chosen
    setups = [s for s in SETUPS if maps or MAPS not in s[1]]
    if _chosen:
        setups = [_chosen]
    resp, errors = None, []
    for name, tools, tool_config in setups:
        try:
            resp = client.models.generate_content(
                model=model, contents=prompt,
                config=types.GenerateContentConfig(tools=tools, tool_config=tool_config))
            if not _chosen:
                print(f"[setup accepted: {name}]" + (f"  (rejected: {errors})" if errors else ""))
            _chosen = (name, tools, tool_config)
            break
        except genai_errors.ClientError as e:
            if e.code != 400:
                raise
            errors.append(f"{name}: {e.message}")
    if resp is None:
        raise SystemExit("Every tool setup was rejected:\n  " + "\n  ".join(errors))
    meta = resp.candidates[0].grounding_metadata
    sources = []
    for ch in (meta.grounding_chunks or []) if meta else []:
        if getattr(ch, "maps", None):
            sources.append({"type": "maps", "title": ch.maps.title, "uri": ch.maps.uri})
        elif getattr(ch, "web", None):
            sources.append({"type": "web", "title": ch.web.title, "uri": ch.web.uri})
    queries = list(getattr(meta, "web_search_queries", None) or []) if meta else []
    return resp.text or "", sources, queries


def named_in_order(text: str, candidates: list[str]) -> list[str]:
    """Candidates that appear in the answer text, in order of first mention."""
    t = norm(text)
    hits = [(t.find(norm(c)), c) for c in candidates if norm(c) and norm(c) in t]
    return [c for _, c in sorted(hits)]


def overlap(real: list[str], sim: list[str]) -> dict:
    """Score how well the simulated list matches the real AI Mode list.

    Both lists are business names in the order the answer named them.
    Return a dict of metrics, e.g. {"metric_name": value, ...}.
    """
    # TODO(human): choose the agreement metric(s) for calibration.
    raise NotImplementedError


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("real_json", nargs="+", help="one or more real AI Mode fixtures")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--model", default=os.environ.get("GEMINI_MODEL", "gemini-3.8-flash"))
    ap.add_argument("--no-maps", action="store_true", help="Google Search grounding only")
    ap.add_argument("--out", default="results.json")
    args = ap.parse_args()

    client = genai.Client()  # reads GEMINI_API_KEY
    results = []
    for path in args.real_json:
        real = json.load(open(path))
        for run in range(1, args.runs + 1):
            text, sources, queries = grounded_answer(client, args.model, real["prompt"], maps=not args.no_maps)
            # Candidate names = real list + anything Maps grounding returned.
            candidates = real["businesses_in_order"] + [s["title"] for s in sources if s["type"] == "maps"]
            sim = named_in_order(text, list(dict.fromkeys(candidates)))
            try:
                score = overlap(real["businesses_in_order"], sim)
            except NotImplementedError:
                score = "(overlap() not implemented yet)"
            print(f"\n=== {real['prompt']} | run {run} ===")
            print("named:", sim)
            print("fan-out queries:", queries or "(none returned)")
            print("sources:", [f'{s["type"]}: {s["title"]}' for s in sources])
            print("overlap:", score)
            results.append({"prompt": real["prompt"], "run": run, "model": args.model, "setup": _chosen[0],
                            "real": real["businesses_in_order"], "named": sim, "queries": queries,
                            "sources": sources, "text": text})
    json.dump(results, open(args.out, "w"), indent=2, ensure_ascii=False)
    print(f"\nSaved {len(results)} runs to {args.out}")


if __name__ == "__main__":
    main()

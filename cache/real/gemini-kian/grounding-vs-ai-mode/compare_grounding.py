"""Does Gemini + Google Search/Maps grounding name the same places as real AI Mode?

Usage:
    pip install google-genai
    export GEMINI_API_KEY=...            # never commit it
    python compare_grounding.py real_ai_mode_date_night.json --runs 3
    python compare_grounding.py --replay results.json  # standard library only

Prints, per run: places Gemini named, the search queries it ran (fan-out, if
returned), the sources it used, and the overlap score against the real answer.
"""
import argparse
import json
import os
from pathlib import Path
import sys

from grounding_evaluation import score_run

VENUE = (40.7408, -74.0080)  # approx. 837 Washington St, Meatpacking District


_chosen = None


def grounded_answer(client, model: str, prompt: str, maps: bool = True):
    from google.genai import errors as genai_errors
    from google.genai import types

    global _chosen
    if _chosen:
        setups = [_chosen]
    else:
        search = types.Tool(google_search=types.GoogleSearch())
        maps_tool = types.Tool(google_maps=types.GoogleMaps())
        loc = types.ToolConfig(retrieval_config=types.RetrievalConfig(
            lat_lng=types.LatLng(latitude=VENUE[0], longitude=VENUE[1])))
        # The first setup the model accepts is reused for subsequent runs.
        setups = [
            ("search+maps+location", [search, maps_tool], loc),
            ("maps+location", [maps_tool], loc),
            ("search+maps", [search, maps_tool], None),
            ("search only", [search], None),
        ]
        if not maps:
            setups = [setups[-1]]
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


def live_runs(args):
    from google import genai

    client = genai.Client()  # reads GEMINI_API_KEY
    for path in args.real_json:
        real = json.loads(path.read_text(encoding="utf-8"))
        for run in range(1, args.runs + 1):
            text, sources, queries = grounded_answer(client, args.model, real["prompt"], maps=not args.no_maps)
            row = score_run({"prompt": real["prompt"], "run": run, "model": args.model, "setup": _chosen[0],
                             "real": real["businesses_in_order"], "queries": queries,
                             "sources": sources, "text": text})
            print(f"\n=== {row['prompt']} | run {run} ===")
            print("recommendations:", row["recommendations"])
            print("extraction:", row["extraction"])
            print("fan-out queries:", queries or "(none returned)")
            print("sources:", [f'{s["type"]}: {s["title"]}' for s in sources])
            print("overlap:", row["overlap"])
            yield row


def print_summary(results):
    scores = [row["overlap"] for row in results]
    scorable = sum(score["first_pick_slots"] for score in scores)
    needs_review = sum(row["extraction"]["status"] == "needs_review" for row in results)
    top3_matches = sum(score["top3_matches"] or 0 for score in scores)
    top3_slots = sum(score["top3_slots"] for score in scores)
    first_matches = sum(score["first_pick_match"] is True for score in scores)
    print(f"Scored {scorable}/{len(results)} runs ({needs_review} need review). "
          f"Top-three overlap: {top3_matches}/{top3_slots}. First-pick matches: {first_matches}/{scorable}.",
          file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("real_json", nargs="*", type=Path, help="one or more real AI Mode fixtures for live runs")
    ap.add_argument("--replay", type=Path, help="score captured rows offline from their stored answer text")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--model", default=os.environ.get("GEMINI_MODEL", "gemini-3.8-flash"))
    ap.add_argument("--no-maps", action="store_true", help="Google Search grounding only")
    ap.add_argument("--out", type=Path, help="new output file (replay defaults to stdout)")
    args = ap.parse_args()
    if bool(args.replay) == bool(args.real_json):
        ap.error("provide either --replay or real AI Mode fixtures")
    output = args.out
    if args.real_json and output is None:
        output = Path("results.scored.json")
    if output and output.exists():
        ap.error(f"{output} already exists; choose a new output path")

    if args.replay:
        rows = json.loads(args.replay.read_text(encoding="utf-8"))
        results = [score_run(row) for row in rows]
    else:
        results = list(live_runs(args))

    if output:
        try:
            with output.open("x", encoding="utf-8") as handle:
                json.dump(results, handle, indent=2, ensure_ascii=False)
                handle.write("\n")
        except FileExistsError:
            ap.error(f"{output} already exists; choose a new output path")
        print(f"Saved {len(results)} runs to {output}", file=sys.stderr)
    else:
        print(json.dumps(results, indent=2, ensure_ascii=False))
    print_summary(results)


if __name__ == "__main__":
    main()

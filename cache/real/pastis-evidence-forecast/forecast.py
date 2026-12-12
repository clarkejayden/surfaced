"""Extract and fit the frozen offline forecast. No fresh outcome input."""
import argparse
from collections import Counter
from fractions import Fraction
import html
from hashlib import sha256
import json
from math import exp, isfinite, log, log1p
from pathlib import Path
import re
import runpy
from statistics import mean
import unicodedata
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
INPUTS = json.loads((HERE / "inputs.json").read_bytes())
PANEL_SHA = "000a5f5bfca6c5a5ec867bbab2a62020ea0fe00a42b8353fdcd8507e2e99ff7f"
RIDGE = 0.01
METHODS = ("candidate", "no_evidence", "fixed", "raw", "history")
STATES = {"ok", "no_answer", "error", "missing"}
WHERE = {"location": "Meatpacking District, New York, NY", "language": "en",
         "coordinates": {"latitude": 40.7406, "longitude": -74.008, "radius": 1000}}
BOILERPLATE = (
    "skip to", "accept all", "manage cookies", "privacy policy", "cookie policy",
    "terms of use", "sign up", "sign in", "log in", "subscribe", "follow us",
    "all rights reserved", "javascript is disabled", "share this",
)
LINK = r"!?\[[^\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)"
REFERENCE = r"!?\[[^\]\n]*\]\[[^\]\n]*\]|\[\^?\d+(?:[\s,–-]+\d+)*\]"
URL = r"(?i)(?:https?://|www\.)[^\s<>]+|(?<![\w@])(?:[\w-]+\.)+(?:com|net|org|edu|gov|info|biz|ai|nyc|io|co)(?:[/#?][^\s<>]*)?(?![\w-])"


def digest(data):
    return sha256(data).hexdigest()


def load(path, expected=None):
    data = path.read_bytes()
    if expected is not None and digest(data) != expected:
        raise ValueError(f"Hash mismatch for {path.name}")
    return json.loads(data)


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()


def slots(rows, prompts, arms, registry=None):
    expected = {(p["id"], run) for p in prompts for run in range(3)}
    indexed = {}
    for row in rows:
        key = row["prompt"], row["run"]
        assert type(row["run"]) is int and key in expected and key not in indexed
        for arm in arms:
            label = row[arm]
            mentions = label["mentions"]
            assert label["status"] in STATES and isinstance(mentions, list)
            assert all(isinstance(m, str) and (registry is None or m in registry) for m in mentions)
            assert len(mentions) == len(set(mentions))
            assert label["status"] == "ok" or not mentions
        indexed[key] = row
    assert indexed.keys() == expected, "Each planned slot must be accounted for"
    return {p["id"]: {arm: [indexed[p["id"], i][arm] for i in range(3)] for arm in arms}
            for p in prompts}


def hits(labels):
    return [set(label["mentions"]) for label in labels if label["status"] == "ok"]


def normalized(text):
    text = re.sub(r"(?<=\w)['’](?=\w)", "", html.unescape(text).casefold())
    chars = [c for c in unicodedata.normalize("NFKD", text.replace("&", " and "))
             if not unicodedata.category(c).startswith("M")]
    return " ".join("".join(c if c.isalnum() else " " for c in chars).split())


def plain(text):
    text = html.unescape(text)
    for pattern in (LINK, REFERENCE, URL, r"<[^>\n]+>"):
        text = re.sub(pattern, " ", text)
    return text


def named(line, names):
    text = f" {normalized(plain(line))} "
    return any(f" {name} " in text for name in names)


def body_lines(raw_markdown, frozen_markdown, title):
    excerpt_lines = set(frozen_markdown.splitlines())
    first_line = True
    fence = None
    html_block = None
    raw_lines = raw_markdown.splitlines()
    for index, raw_line in enumerate(raw_lines):
        line = raw_line.strip()
        if not line:
            continue
        was_first = first_line
        first_line = False
        marker = re.match(r"(\x60{3,}|~{3,})", line)
        if marker:
            if fence is None:
                fence = marker[0]
            elif marker[0].startswith(fence) and not line[marker.end():].strip():
                fence = None
            continue
        if fence:
            continue
        if html_block:
            if re.search(html_block, line, re.I):
                html_block = None
            continue
        if line.startswith("<!--") and "-->" not in line:
            html_block = "-->"
        tag = re.match(r"<(nav|header|footer|script|style|aside|div|table|ul|ol|section)\b", line, re.I)
        if tag and not re.search(rf"</{tag[1]}\s*>", line, re.I) and not line.endswith("/>"):
            html_block = rf"</{tag[1]}\s*>"
        starts = line.lstrip("*_~").lstrip(' "\'“‘')
        if (was_first or not starts or not starts[0].isalnum() or "|" in line or
                raw_line.startswith(("    ", "\t")) or re.match(r"(?:[*+-]|\d+[.)])\s", line)):
            continue
        if index + 1 < len(raw_lines) and re.fullmatch(r"(?:=+|-+)", raw_lines[index + 1].strip()):
            continue
        excerpt_line = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", line)
        excerpt_line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", excerpt_line).strip()
        if excerpt_line not in excerpt_lines or (title and normalized(excerpt_line) == normalized(title)):
            continue
        prose = plain(line).strip("*_~ ")
        words = normalized(prose)
        if (len(words.split()) >= 8 and re.search(r"""[.!?]["'”’)]*$""", prose) and
                not any(words == prefix or words.startswith(prefix + " ") for prefix in BOILERPLATE)):
            yield prose


def independent(url, domains):
    host = urlsplit(url).hostname.rstrip(".")
    return all(host != domain and not host.endswith("." + domain) for domain in domains)


def publisher_excerpt(markdown):
    """Replay the collector's newline, formatting and UTF-16 excerpt bounds."""
    lines = (line.strip() for line in re.split(r"\r?\n", markdown))
    cleaned = []
    for line in lines:
        if not line or re.match(r'!\[|\{\s*"@context"|skip to|accept all|manage cookies|javascript is disabled', line, re.I):
            continue
        line = re.sub(r"!\[[^\]]*\]\([^)]+\)", "", line)
        line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line).strip()
        if 3 <= len(line.encode("utf-16-le")) // 2 < 1700:
            cleaned.append(line)
    return "\n".join(dict.fromkeys(cleaned)).encode("utf-16-le")[:5000].decode("utf-16-le", "surrogatepass")


def evidence(raw, prompts, inputs, panel):
    hashes = inputs["raw_sha256"]
    registry = {v["id"]: v for v in load(raw / "businesses.json", hashes["businesses.json"])}
    identities = {
        v: (tuple(filter(None, map(normalized, [registry[v]["name"], *registry[v]["aliases"]]))),
            registry[v]["domains"]) for v in panel
    }
    assert all(names for names, _ in identities.values())
    frozen = load(raw / "frozen.json", hashes["frozen.json"])
    ranked = load(raw / "ranked-evidence.json", hashes["ranked-evidence.json"])
    seal = load(raw / "evidence-seal.json", hashes["evidence-seal.json"])
    assert seal["sha256"] == hashes["frozen.json"] and seal["ranked_evidence_sha256"] == hashes["ranked-evidence.json"]
    prompt_ids = [p["id"] for p in prompts]
    for queries in (ranked["queries"], seal["queries"]):
        assert [q["prompt"] for q in queries] == prompt_ids
    assert set(frozen["context"]) == set(prompt_ids)
    assert set(frozen["snapshots"]) == {s for ids in frozen["context"].values() for s in ids}

    pages = {}
    assert [p["key"] for p in seal["pages"]] == [p["key"] for p in ranked["pages"]]
    for meta, request in zip(seal["pages"], ranked["pages"]):
        key = meta["key"]
        assert key not in pages and key == digest(request["args"]["url"].encode())
        capture = load(raw / "pages" / f"{key}.json", meta["sha256"]) if meta["sha256"] else None
        if capture is not None:
            assert capture["args"] == request["args"]
        if meta["status"] == "ok":
            assert capture["status"] == "ok" and capture["data"]["statusCode"] == 200
            assert isinstance(capture["data"]["body"], str)
            markdown = capture["data"]["body"]
            excerpt = publisher_excerpt(markdown)
            # Node hashes a dangling high surrogate as the replacement character.
            assert digest(excerpt.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace").encode()) == meta["excerpt_sha256"]
            pages[key] = (markdown, re.sub(r"[\ud800-\udbff]$", "", excerpt.strip()).rstrip())
        else:
            pages[key] = None

    output = {}
    for p, query, receipt in zip(prompts, ranked["queries"], seal["queries"]):
        pid = p["id"]
        assert query["status"] == receipt["status"] and query["capture_sha256"] == receipt["capture_sha256"]
        if query["capture_sha256"]:
            capture = load(raw / "ordinary" / f"{pid}.json", query["capture_sha256"])
            assert capture["args"] == {**WHERE, "query": p["text"]}
            assert capture["status"] == query["status"]
        else:
            assert query["status"] == "missing"
        assert [r["id"] for r in receipt["sources"]] == frozen["context"][pid]
        results = {result["rank"]: result for result in query["results"]}
        publishers = {publisher["rank"]: publisher for publisher in query["publishers"]}
        assert len(publishers) == len(query["publishers"]) <= 3
        assert len(query["places"]) <= 3 and len(results) == len(query["results"]) <= 8
        assert [{"key": row["key"], "rank": row["rank"]} for row in query["publishers"]] == receipt["page_requests"]
        matrix = {v: [0.0, 0.0, 0.0] for v in panel}
        seen = set()
        counts = Counter()
        for source in receipt["sources"]:
            snap = frozen["snapshots"][source["id"]]
            retrieval = snap["retrieval"]
            rank, channel = retrieval["rank"], retrieval["channel"]
            assert (channel, rank) == (source["channel"], source["rank"]) and (channel, rank) not in seen
            seen.add((channel, rank))
            assert digest(snap["markdown"].encode()) == source["sha256"]
            if channel == "local_pack":
                assert 1 <= rank <= 3
                name = snap["markdown"].splitlines()[1]
                assert name == query["places"][rank - 1]["name"].strip()
                counts["local"] += 1
                if query["status"] == "ok":
                    for venue, (names, _) in identities.items():
                        if named(name, names):
                            matrix[venue][1] = max(matrix[venue][1], 1 / rank)
                continue
            assert channel == "organic" and 1 <= rank <= 8
            result = results[rank]
            assert snap["url"] == result["url"]
            counts["organic"] += 1
            snippet = retrieval["snippet"].splitlines()[1:]
            body = ()
            publisher = publishers.get(rank)
            if publisher:
                assert publisher["url"] == snap["url"] and publisher["key"] == digest(snap["url"].encode())
            if "page" in retrieval:
                assert publisher and pages[publisher["key"]] is not None
                page = retrieval["page"]["markdown"]
                markdown, expected_page = pages[publisher["key"]]
                assert page == expected_page
                counts["publisher"] += 1
                body = tuple(body_lines(markdown, page, result.get("title") or ""))
                counts["publisher_with_usable_prose"] += int(bool(body))
            if query["status"] == "ok":
                for venue, (names, domains) in identities.items():
                    if independent(snap["url"], domains):
                        if any(named(line, names) for line in snippet):
                            matrix[venue][0] = max(matrix[venue][0], 1 / rank)
                        if any(named(line, names) for line in body):
                            matrix[venue][2] = 1.0
        assert counts["organic"] == receipt["organic"] and counts["local"] == receipt["localCards"]
        assert counts["publisher"] == receipt["fetchedPages"]
        output[pid] = (matrix, {"ordinary_status": query["status"],
                                **{k: counts[k] for k in ("organic", "local", "publisher", "publisher_with_usable_prose")}})
    return output, registry


def sigmoid(z):
    return 1 / (1 + exp(-z)) if z >= 0 else exp(z) / (1 + exp(z))


def offset(p):
    clipped = min(0.99, max(0.01, p))
    return log(clipped / (1 - clipped))


def solve(matrix, values):
    rows = [list(row) + [v] for row, v in zip(matrix, values)]
    for i in range(len(rows)):
        pivot = max(range(i, len(rows)), key=lambda j: abs(rows[j][i]))
        rows[i], rows[pivot] = rows[pivot], rows[i]
        rows[i] = [v / rows[i][i] for v in rows[i]]
        for j in range(len(rows)):
            if j != i:
                factor = rows[j][i]
                rows[j] = [old - factor * basis for old, basis in zip(rows[j], rows[i])]
    return [row[-1] for row in rows]


def fit(examples, columns):
    """Each row is (fixed offset, features including intercept, observed rate)."""
    assert examples
    beta = [0.0] * columns

    def objective(candidate):
        loss = 0.0
        for base, features, target in examples:
            z = base + sum(b * x for b, x in zip(candidate, features))
            loss += max(z, 0) - target * z + log1p(exp(-abs(z)))
        return loss / len(examples) + RIDGE / 2 * sum(b * b for b in candidate)

    for i in range(101):
        grad = [RIDGE * b for b in beta]
        hessian = [[RIDGE * (j == k) for k in range(columns)] for j in range(columns)]
        for base, features, target in examples:
            x = features[:columns]
            p = sigmoid(base + sum(b * v for b, v in zip(beta, x)))
            for j in range(columns):
                grad[j] += (p - target) * x[j] / len(examples)
                for k in range(columns):
                    hessian[j][k] += p * (1 - p) * x[j] * x[k] / len(examples)
        gradient = max(map(abs, grad))
        if gradient < 1e-10:
            return {"coefficients": beta, "steps": i, "max_abs_gradient": gradient}
        if i == 100:
            break
        delta = solve(hessian, grad)
        loss = objective(beta)
        scale = 1.0
        while True:
            proposed = [b - scale * d for b, d in zip(beta, delta)]
            if objective(proposed) <= loss:
                beta = proposed
                break
            scale /= 2
    raise ValueError("Newton fit did not converge")


def check_prompts(prompts):
    assert len(prompts) == len({p["id"] for p in prompts}) == 30
    assert len({normalized(p["text"]) for p in prompts}) == 30
    intents = Counter(p["intent"] for p in prompts)
    assert len(intents) == 5 and set(intents.values()) == {6}


def train_predict(training_root, holdout_root):
    train, fresh = (INPUTS[k] for k in ("training", "holdout"))
    historic_public = ROOT / train["public"]
    holdout_public = holdout_root / fresh["public"]
    train_hash = train["public_sha256"]
    old = load(historic_public / "prompts.json", train_hash["prompts.json"])
    new = load(holdout_public / "prompts.json", fresh["public_sha256"]["prompts.json"])
    check_prompts(old)
    check_prompts(new)
    assert not ({p["id"] for p in old} & {p["id"] for p in new})
    assert len({normalized(p["text"]) for p in old + new}) == 60
    panel = load(ROOT / "cache/real/pastis-replication/panel-ids.json", PANEL_SHA)
    assert len(panel) == len(set(panel)) == 11
    load(historic_public / "collection-manifest.json", train_hash["collection-manifest.json"])
    assert digest((historic_public / "score.py").read_bytes()) == train_hash["score.py"]
    original = runpy.run_path(str(historic_public / "score.py"))
    prior = original["history_rates"](panel, old + new)
    train_evidence, registry = evidence(training_root / train["raw"], old, train, panel)
    fresh_dir = holdout_root / fresh["raw"]
    fresh_evidence, _ = evidence(fresh_dir, new, fresh, panel)
    train_slots = slots(load(historic_public / "observations.json", train_hash["observations.json"]),
                        old, ("google", "haiku"), registry)
    raw_hash = fresh["raw_sha256"]
    blind_seal = load(fresh_dir / "forecast-seal.json", raw_hash["forecast-seal.json"])
    assert blind_seal["artifacts"]["model-labels.json"] == raw_hash["model-labels.json"]
    fresh_slots = slots(load(fresh_dir / "model-labels.json", raw_hash["model-labels.json"]),
                        new, ("baseline",), registry)

    examples = []
    train_positives = Counter()
    train_paired = 0
    for p in old:
        q = train_slots[p["id"]]
        raw, real = hits(q["haiku"]), hits(q["google"])
        if not raw or not real:
            continue
        train_paired += 1
        matrix, _ = train_evidence[p["id"]]
        for venue in panel:
            history = prior[p["intent"]][venue]
            raw_rate = Fraction(sum(venue in r for r in raw), len(raw))
            observed = mean(venue in r for r in real)
            train_positives[venue] += int(observed > 0)
            examples.append((offset(float((history + raw_rate) / 2)), [1, *matrix[venue]], observed))

    full, restricted = fit(examples, 4), fit(examples, 1)
    predictions = []
    for p in new:
        pid = p["id"]
        labels = fresh_slots[pid]["baseline"]
        raw = hits(labels)
        matrix, coverage = fresh_evidence[pid]
        probabilities = {m: [] for m in METHODS}
        for v in panel:
            history = prior[p["intent"]][v]
            raw_fraction = Fraction(sum(v in r for r in raw), len(raw)) if raw else None
            raw_rate = float(raw_fraction) if raw else None
            fixed = float((history + raw_fraction) / 2) if raw else None
            base = offset(fixed if fixed is not None else history)
            candidate = sigmoid(base + sum(b * x for b, x in zip(full["coefficients"], [1, *matrix[v]])))
            no_evidence = sigmoid(base + restricted["coefficients"][0])
            for method, value in zip(METHODS, (candidate, no_evidence, fixed, raw_rate, float(history))):
                assert value is None or (isfinite(value) and 0 <= value <= 1)
                probabilities[method].append(value)
        predictions.append({
            "prompt": pid, "intent": p["intent"], "baseline_sha256": digest(canonical(labels)),
            "baseline_statuses": [r["status"] for r in labels],
            "insufficient_raw_evidence": not raw, "source_coverage": coverage,
            "evidence": [matrix[v] for v in panel], "p": probabilities,
        })
    return {
        "protocol_sha256": digest((HERE / "protocol.md").read_bytes()),
        "inputs_sha256": digest((HERE / "inputs.json").read_bytes()),
        "panel": panel, "feature_order": ["intercept", "organic", "local", "body"],
        "candidate": full, "no_evidence": restricted, "training_paired_questions": train_paired,
        "training_cells": len(examples), "training_google_positive_questions": dict(train_positives),
        "training_coverage": {arm: dict(Counter(label["status"] for q in train_slots.values() for label in q[arm]))
                              for arm in ("google", "haiku")},
        "training_nonzero_evidence_cells": [sum(x[i] != 0 for _, x, _ in examples) for i in range(1, 4)],
        "predictions": predictions,
    }


def write_predictions(value, path):
    # A single line per question preserves exact floats and keeps the lock easy to inspect.
    with path.open("x") as output:
        output.write("{\n")
        for key, item in value.items():
            if key != "predictions":
                output.write(f'  "{key}": {json.dumps(item, allow_nan=False)},\n')
        lines = [json.dumps(row, allow_nan=False) for row in value["predictions"]]
        output.write('  "predictions": [\n    ' + ",\n    ".join(lines) + "\n  ]\n}\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--training-root", type=Path, required=True, help="#35 worktree")
    parser.add_argument("--holdout-root", type=Path, required=True, help="discovery worktree")
    parser.add_argument("--output", type=Path, required=True, help="new prediction lock path")
    args = parser.parse_args()
    write_predictions(train_predict(args.training_root, args.holdout_root), args.output)

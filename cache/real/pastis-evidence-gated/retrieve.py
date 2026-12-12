"""Plan String fetches and validate reviewed passages using private URL-keyed pages."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[3]
RAW = ROOT / "cache/raw/pastis-evidence-gated"
PAIRED = RAW.parent / "pastis-places-paired"
PUBLIC = Path(__file__).resolve().parent
PRIOR = PUBLIC.parent / "pastis-places-paired"
REPLICATION = PUBLIC.parent / "pastis-replication"
BLOCK = ("google.com", "goo.gl", "googleusercontent.com", "apple.com", "facebook.com",
         "instagram.com", "tiktok.com", "yelp.com", "tripadvisor.com", "foursquare.com",
         "opentable.com", "resy.com", "doordash.com", "ubereats.com", "seamless.com",
         "grubhub.com", "toasttab.com", "linktr.ee", "maps.app.goo.gl", "usestring.ai")
TRACKING = {"y_source", "gclid", "fbclid"}
LINK_RE = re.compile(r"(?<!!)\[([^\]\n]+)\]\(<?([^\s)>]+)>?\)")
LINK_PRIORITY = {
    "cheap_eats": ("menu",),
    "date_night": ("reserv", "menu", "hours"),
    "drinks": ("wine|cocktail|drink|beverage", "menu", "hours"),
    "group_dinner": ("private.din|group.din|parties|private.event|large.part", "reserv", "menu"),
    "quick_lunch": ("lunch", "menu", "hours"),
}


def read(path):
    return json.loads(path.read_bytes())


def digest(text):
    return sha256(text.encode()).hexdigest()


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        json.dump(value, tmp, indent=2, ensure_ascii=False)
        tmp.write("\n")
    os.replace(tmp.name, path)


def normalize_url(value):
    if not isinstance(value, str):
        return None
    try:
        u = urlsplit(value)
        host = u.hostname or ""
        if (u.scheme not in ("http", "https") or u.username or u.password or u.port or
                not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host) or
                host.split(".")[-1].isdigit() or
                any(host == d or host.endswith("." + d) for d in BLOCK)):
            return None
        query = urlencode([(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True)
                           if not k.lower().startswith("utm_") and k.lower() not in TRACKING])
        return urlunsplit((u.scheme, host, u.path or "/", query, ""))
    except ValueError:
        return None


def page_path(url):
    return RAW / "pages" / (digest(url) + ".json")


def page(url):
    path = page_path(url)
    if not path.exists():
        return {"status": "unacquired", "url": url}
    document = read(path)
    assert document["url"] == url
    return document


def local_link(url, body, intent):
    for pattern in LINK_PRIORITY[intent]:
        for label, href in LINK_RE.findall(body):
            link = normalize_url(urljoin(url, href))
            if (link and link != url and host(link) == host(url) and not urlsplit(link).query and
                    not re.search(r"\.(?:jpe?g|png|svg|zip)$", urlsplit(link).path, re.I) and
                    re.search(pattern, label.lower() + " " + urlsplit(link).path.lower())):
                return link
    return None


def host(url):
    return (urlsplit(url).hostname or "").removeprefix("www.")


def plan(captures, follow):
    tasks = []
    for capture in captures:
        for rank, place in enumerate((capture["places"] or [])[:2], 1):
            url = normalize_url(place.get("url"))
            item = {"query": capture["id"], "rank": rank, "name": place.get("name") or "",
                    "url": url, "status": "eligible" if url else "no_eligible_website"}
            tasks.append(item)
            if url and follow:
                document = page(url)
                link = local_link(url, document.get("body", ""), capture["intent"]) if document["status"] == "ok" else None
                if link:
                    tasks.append({**item, "url": link, "parent": url})
    return tasks


def frozen_captures():
    prompts = {p["id"]: p for p in read(REPLICATION / "prompts.json")}
    result = []
    for item in read(PRIOR / "retrieval.json")["queries"]:
        query = item["prompt"]
        text = (PAIRED / (query + ".json")).read_text()
        assert digest(text) == item["capture_sha256"]
        capture = json.loads(text)
        assert capture["args"]["query"] == prompts[query]["text"]
        result.append({**capture, "id": query, "intent": prompts[query]["intent"]})
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("initial", "follow", "review", "freeze"))
    parser.add_argument("--capture", type=Path,
                        help="Private new-query JSON with id, intent, and independently ranked Places rows")
    args = parser.parse_args()
    captures = [read(args.capture)] if args.capture else frozen_captures()
    tasks = plan(captures, args.mode != "initial")
    urls = list(dict.fromkeys(item["url"] for item in tasks if item["url"]))
    assert len(urls) <= 40
    if args.mode in ("initial", "follow"):
        planned = fetch_plan(tasks, args.capture)
        print(json.dumps([url for url in urls if url in planned and not page_path(url).exists()]))
        return
    if args.mode == "review":
        print(json.dumps([{**item, "acquisition": page(item["url"]) if item["url"] else None}
                          for item in tasks], ensure_ascii=False))
        return
    freeze(tasks, args.capture)


def fetch_plan(tasks, new_query):
    roots = {item["url"] for item in tasks if item["url"] and "parent" not in item}
    follow = list(dict.fromkeys(item["url"] for item in tasks if "parent" in item and item["url"] not in roots))
    return roots | set(follow if new_query else follow[:6])


def freeze(tasks, new_query):
    planned = fetch_plan(tasks, new_query)
    namespace = new_query.stem if new_query else "paired"
    decisions = read(RAW / (namespace + "-review.json"))
    used = set()
    approved = []
    checked = []
    for item in tasks:
        url = item["url"]
        key = (item["query"], item["rank"], url)
        document = page(url) if url else {"status": item["status"]}
        acquisition = document["status"]
        if url and url not in planned:
            document = {}
            acquisition = "budget_limited"
        else:
            assert acquisition != "unacquired", key
        body_hash = digest(document["body"]) if "body" in document else None
        matches = [d for d in decisions if (d["query"], d["rank"], d["url"]) == key]
        assert len(matches) == (1 if acquisition == "ok" else 0), key
        record = {k: v for k, v in item.items() if k not in ("name", "status")}
        record.update(acquisition=acquisition, fetched_at=document.get("fetched_at"), page_sha256=body_hash)
        if matches:
            decision = matches[0]
            record["review"] = decision["reason"]
            used.add(key)
            passage = " ".join(decision.get("passage", "").split())
            if passage:
                assert 5 <= len(passage.split()) <= 40 and len(passage) <= 320
                assert passage in " ".join(document["body"].split()), key
                identity = (item["query"], item["name"].casefold(), passage)
                if not any(row["identity"] == list(identity) for row in approved):
                    markup = item["name"] + "\n" + passage
                    record["source_sha256"] = digest(markup)
                    approved.append({**record, "identity": list(identity), "markdown": markup})
                else:
                    record["review"] = "duplicate_passage"
        checked.append(record)
    assert len(used) == len(decisions)
    public = {"protocol_sha256": digest((PUBLIC / "protocol.md").read_text()),
              "persisted_fetches": len(planned),
              "earlier_unpersisted_attempts": 0 if new_query else 17, "candidates": checked}
    save(RAW / (namespace + "-evidence.json"), approved)
    if new_query:
        save(RAW / (namespace + "-retrieval.json"), public)
    else:
        (PUBLIC / "retrieval.json").write_text(json.dumps(public, indent=2) + "\n")


if __name__ == "__main__":
    main()

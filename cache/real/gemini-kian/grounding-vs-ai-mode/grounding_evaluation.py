"""Extract ranked recommendations from Gemini answer Markdown and score them."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import unicodedata


REVIEW_FILE = Path(__file__).with_name("reviewed_answers.json")
TOP_K = 3
ALIASES = {
    "rh rooftop": "rh rooftop restaurant at rh new york",
    "rh rooftop restaurant": "rh rooftop restaurant at rh new york",
    "meduza": "meduza mediterrania new york",
    "meduza mediterrania": "meduza mediterrania new york",
}

HEADING = re.compile(r"^#{1,6}\s+(.+)$")
RANKED = re.compile(r"(\d+)[.)]\s+(.+)")
BULLET = re.compile(r"[-*+]\s+(.+)")
BOLD_NAME = r"\*\*(?P<name>[^*:]+?)\*\*"
PARENTHETICAL = r"\*?\((?P<note>[^()]*)\)\*?"
RANKED_NAME = re.compile(rf"(?:[^:*]+:\s+)?{BOLD_NAME}(?:\s+(?:{PARENTHETICAL}|[—–]\s+.+))?")
VENUE_BULLET = re.compile(rf"{BOLD_NAME}\s+{PARENTHETICAL}(?::\s+.+)?")
ADDRESS = re.compile(r"[-*+]\s+\*\*(?:Address|Location):\*\*\s*\d", re.IGNORECASE)
LOCATION_DETAIL = re.compile(r"\s+[-*+]\s+\*\*(?:Price Range|Address|Location):\*\*", re.IGNORECASE)
CATEGORY_DETAIL = re.compile(r"\s+[-*+]\s+\*\*(?:The Vibe|Vibe|Highlights):\*\*", re.IGNORECASE)
RANKED_DETAIL = re.compile(r"[-*+]\s+\*\*[^*:]+:\*\*")
TIP = re.compile(r"(?:.*\bTips?(?:\s+for\b.*)?|Quick Recommendation):?", re.IGNORECASE)


def venue_key(name: str) -> str:
    name = unicodedata.normalize("NFKD", name.casefold()).encode("ascii", "ignore").decode()
    name = re.sub(r"\bno\.?\s*(?=\d)", "no ", name)
    name = " ".join(re.sub(r"[^a-z0-9\s]", "", name).split())
    return ALIASES.get(name, name)


def distinct_venues(names: list[str]) -> dict[str, str]:
    """Keep the spelling and position of the first occurrence of each venue."""
    distinct = {}
    for name in names:
        if key := venue_key(name):
            distinct.setdefault(key, name)
    return distinct


class NeedsReview(ValueError):
    pass


def venue_name(match: re.Match | None) -> str:
    if match:
        name = match["name"].strip()
        if name and not re.search(r"\bor\b|\s/\s|[;!?]", name, re.IGNORECASE):
            return name
    raise NeedsReview("expected one bold venue name")


def category_venues(body: list[str]) -> list[str]:
    """A category contains separate top-level venue bullets with location context."""
    names = []
    for index, line in enumerate(body):
        if not line.strip() or line.strip() in {"---", "***", "___"}:
            continue
        if names and (LOCATION_DETAIL.match(line) or CATEGORY_DETAIL.match(line)):
            continue
        item = BULLET.fullmatch(line)
        entry = VENUE_BULLET.fullmatch(item[1]) if item else None
        name = venue_name(entry)
        if not re.match(r"\d", entry["note"]) and not (
            index + 1 < len(body) and LOCATION_DETAIL.match(body[index + 1])
        ):
            raise NeedsReview("venue bullet lacks a street number or labeled details")
        names.append(name)
    if not names:
        raise NeedsReview("expected a category with venue bullets or a numbered venue heading")
    return names


def markdown_venues(text: str) -> list[str]:
    sections = []
    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        if line.lstrip().startswith(("```", "~~~")):
            raise NeedsReview("fenced Markdown requires review")
        if heading := HEADING.fullmatch(line):
            sections.append((heading[1], []))
        elif sections:
            sections[-1][1].append(line)
        elif BULLET.fullmatch(line.lstrip()) or RANKED.fullmatch(line.lstrip()):
            raise NeedsReview("recommendations outside a supported section")

    names = []
    expected_rank = 1
    saw_category = False
    for heading, body in sections:
        if TIP.fullmatch(heading.strip("*")):
            continue
        try:
            if ranked := RANKED.fullmatch(heading):
                if saw_category or int(ranked[1]) != expected_rank:
                    raise NeedsReview("numbered venues must start at 1 and stay in order")
                name = venue_name(RANKED_NAME.fullmatch(ranked[2]))
                if not any(ADDRESS.match(line) for line in body):
                    raise NeedsReview("numbered venue lacks a labeled street address")
                if any(BULLET.fullmatch(line.lstrip()) and not RANKED_DETAIL.match(line) for line in body):
                    raise NeedsReview("numbered venue contains an unsupported list")
                names.append(name)
                expected_rank += 1
            else:
                names.extend(category_venues(body))
                saw_category = True
        except NeedsReview as exc:
            raise NeedsReview(f"{heading}: {exc}") from exc
    if not names:
        raise NeedsReview("no supported recommendation list found")
    return names


def extract_recommendations(text: str) -> tuple[list[str], dict]:
    # A human review applies only to the exact answer and never uses reference labels.
    reviews = json.loads(REVIEW_FILE.read_text(encoding="utf-8"))
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    if review := reviews.get(digest):
        return list(distinct_venues(review["recommendations"]).values()), {
            "status": "human_reviewed", "reason": review["source"], "answer_sha256": digest,
        }
    try:
        return list(distinct_venues(markdown_venues(text)).values()), {"status": "parsed"}
    except NeedsReview as exc:
        return [], {"status": "needs_review", "reason": str(exc), "answer_sha256": digest}


def overlap(real: list[str], sim: list[str]) -> dict:
    real_top = list(distinct_venues(real))[:TOP_K]
    sim_top = list(distinct_venues(sim))[:TOP_K]
    if not real_top or not sim_top:
        return {"top3_matches": None, "top3_slots": 0, "first_pick_match": None, "first_pick_slots": 0}
    return {
        "top3_matches": len(set(real_top).intersection(sim_top)),
        "top3_slots": TOP_K,
        "first_pick_match": real_top[0] == sim_top[0],
        "first_pick_slots": 1,
    }


def score_run(row: dict) -> dict:
    recommendations, extraction = extract_recommendations(row["text"])
    return {
        "named": recommendations,  # compatibility for new live rows
        **row,  # retain historical fields verbatim during replay
        "recommendations": recommendations,
        "extraction": extraction,
        "overlap": overlap(row["real"], recommendations),
    }

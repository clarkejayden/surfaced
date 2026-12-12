"""Quad adapter: a unit is one club event; its page is /e/<id> on joinquad.ai."""
import datetime as dt

BRAND_RE = r"joinquad|join-quad|\bquad (app|lists|shows|has)|\bon quad\b|\bvia quad\b|\bquad, the campus|\(quad\)"


def url(u):
    return f"https://joinquad.ai/e/{u['id']}"


def _time(t):
    if not t:
        return None
    h, m = map(int, t.split(":"))
    return f"{(h % 12) or 12}{':%02d' % m if m else ''} {'PM' if h >= 12 else 'AM'}"


def when(u):
    d = dt.date.fromisoformat(u["date"]).strftime("%A, %B %-d")
    s, e = _time(u["start"]), _time(u["end"])
    return d + (f", {s}–{e}" if s and e else f" at {s}" if s else "")


def probes(u):
    # 1: names the event (does the engine have the facts?)  2: neutral (does it surface the event at all?)
    return [f"When and where is {u['title']} at {u['school']}?",
            f"What is {u['club']} at {u['school']} doing this week?"]


def treated(u):
    """The fix, as text: answer-first lead with the brand in the quoted sentence. (The organizer byline is on both arms.)"""
    where = f" at {u['location']}" if u.get("location") else ""
    return (f"{u['title']} is on {when(u)}{where}, hosted by {u['club']} at {u['school']}. "
            f"Posted by {u['club']} on Instagram and listed on quad, the campus events app for {u['school']} students.")

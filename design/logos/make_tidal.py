"""Surfaced — Tidal brand kit.

Writes SVG + PNG for: primary (stacked), horizontal lockup, app icon,
light-background version and one-colour (mono) version into surfaced-tidal/.
"""
import os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "surfaced-tidal")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FONT = "https://fonts.googleapis.com/css2?family=Sora:wght@600&display=block"

NAVY, FOAM, AQUA, BLUE = "#0B1B3A", "#E8F6F3", "#3DD6C6", "#1E7BFF"
LIGHT_BG = "#F2F8F7"


def mark(cx, cy, scale, top, bottom, bubble):
    """The S: two 3/4 arcs sharing a midpoint, plus the rising bubble.
    Drawn in a 300-unit space whose visual centre is (158,150)."""
    return f'''<g transform="translate({cx},{cy}) scale({scale}) translate(-158,-150)">
    <path d="M190 85 A46 46 0 1 0 150 154" fill="none" stroke="{top}" stroke-width="30" stroke-linecap="round"/>
    <path d="M150 154 A46 46 0 1 1 110 223" fill="none" stroke="{bottom}" stroke-width="30" stroke-linecap="round"/>
    <circle cx="214" cy="52" r="13" fill="{bubble}"/>
  </g>'''


def doc(w, h, body, bg=None, rx=0):
    rect = f'<rect width="{w}" height="{h}" rx="{rx}" fill="{bg}"/>' if bg else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">
  <style>@import url('{FONT}');
    .w{{font-family:'Sora',sans-serif;font-weight:600;letter-spacing:.01em}}</style>
  <defs><linearGradient id="tide" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="{AQUA}"/><stop offset="1" stop-color="{BLUE}"/></linearGradient></defs>
  {rect}
  {body}
</svg>
'''


def word(x, y, size, fill, anchor="middle"):
    return f'<text x="{x}" y="{y}" text-anchor="{anchor}" class="w" font-size="{size}" fill="{fill}">surfaced</text>'


# name -> (svg, px width, px height, transparent?)
ASSETS = {
    "primary": (doc(300, 300, mark(150, 128, .8, FOAM, "url(#tide)", AQUA) + word(150, 282, 34, FOAM), NAVY), 1200, 1200, False),
    "horizontal": (doc(640, 240, mark(118, 120, .72, FOAM, "url(#tide)", AQUA) + word(214, 146, 72, FOAM, "start"), NAVY), 1600, 600, False),
    "icon": (doc(300, 300, mark(150, 150, .95, FOAM, "url(#tide)", AQUA), NAVY, rx=66), 1024, 1024, True),
    "light": (doc(300, 300, mark(150, 128, .8, NAVY, "url(#tide)", AQUA) + word(150, 282, 34, NAVY), LIGHT_BG), 1200, 1200, False),
    "mono": (doc(300, 300, mark(150, 128, .8, FOAM, FOAM, FOAM) + word(150, 282, 34, FOAM), NAVY), 1200, 1200, False),
}


def render(svg, png, w, h, transparent):
    html = os.path.join(OUT, "_r.html")
    open(html, "w").write(
        f"<!DOCTYPE html><html><head><style>html,body{{margin:0;width:{w}px;height:{h}px;overflow:hidden;background:transparent}}"
        f"svg{{display:block;width:{w}px;height:{h}px}}</style></head><body>{svg}</body></html>")
    args = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--window-size={w},{h}",
            "--virtual-time-budget=4000", f"--screenshot={png}"]
    if transparent:
        args.append("--default-background-color=00000000")
    subprocess.run(args + ["file://" + html], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.remove(html)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, (svg, w, h, transparent) in ASSETS.items():
        base = os.path.join(OUT, f"surfaced-tidal-{name}")
        open(base + ".svg", "w").write(svg)
        render(svg, base + ".png", w, h, transparent)
        print("wrote", base + ".png")

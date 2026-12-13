"""Generate the Surfaced S monogram in four palette/font pairings.

Outputs to surfaced-s/: one SVG (fonts via @import) and one 1200px PNG each.
"""
import os, subprocess, sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "surfaced-s")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# name, bg, top-arc, bottom-arc gradient (a->b), bubble, text, font family, weight, extra css
VARIANTS = [
    ("tidal",    "#0B1B3A", "#E8F6F3", ("#3DD6C6", "#1E7BFF"), "#3DD6C6", "#E8F6F3", "Sora",           600, "letter-spacing:.02em"),
    ("sunrise",  "#F5EDE3", "#14110F", ("#FF6B4A", "#FF9A5C"), "#FF6B4A", "#14110F", "Fraunces",       600, "font-style:italic;letter-spacing:-.01em"),
    ("electric", "#0D0F1A", "#F4F5FA", ("#3A5BFF", "#7B8CFF"), "#C6F432", "#F4F5FA", "Space Grotesk",  600, "letter-spacing:-.02em"),
    ("calm",     "#F7F1E8", "#1E3A34", ("#E8956B", "#F2B58E"), "#E8956B", "#1E3A34", "Manrope",        800, "letter-spacing:-.01em"),
]

FONTS_URL = ("https://fonts.googleapis.com/css2?family=Sora:wght@600"
             "&family=Fraunces:ital,wght@1,600&family=Space+Grotesk:wght@600"
             "&family=Manrope:wght@800&display=block")


def svg(name, bg, top, grad, bubble, text, family, weight, extra):
    # S = two 3/4 arcs (r=46) stacked on a shared midpoint, round caps.
    # Top arc: centre (150,108); bottom arc: centre (150,200); join at (150,154).
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
  <style>@import url('{FONTS_URL}');
    .w{{font-family:'{family}',sans-serif;font-weight:{weight};font-size:34px;{extra}}}</style>
  <defs><linearGradient id="g-{name}" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="{grad[0]}"/><stop offset="1" stop-color="{grad[1]}"/></linearGradient></defs>
  <rect width="300" height="300" fill="{bg}"/>
  <g transform="translate(150,128) scale(.8) translate(-150,-150)">
  <path d="M190 85 A46 46 0 1 0 150 154" fill="none" stroke="{top}" stroke-width="30" stroke-linecap="round"/>
  <path d="M150 154 A46 46 0 1 1 110 223" fill="none" stroke="url(#g-{name})" stroke-width="30" stroke-linecap="round"/>
  <circle cx="214" cy="52" r="13" fill="{bubble}"/>
  </g>
  <text x="150" y="282" text-anchor="middle" class="w" fill="{text}">surfaced</text>
</svg>
'''


def main():
    os.makedirs(OUT, exist_ok=True)
    for v in VARIANTS:
        name = v[0]
        s = svg(*v)
        svg_path = os.path.join(OUT, f"surfaced-s-{name}.svg")
        open(svg_path, "w").write(s)
        html_path = os.path.join(OUT, f"_{name}.html")
        open(html_path, "w").write(
            "<!DOCTYPE html><html><head><style>html,body{margin:0;width:1200px;height:1200px;overflow:hidden}"
            "svg{display:block;width:1200px;height:1200px}</style></head><body>" + s + "</body></html>")
        png = os.path.join(OUT, f"surfaced-s-{name}.png")
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        "--window-size=1200,1200", "--virtual-time-budget=4000",
                        f"--screenshot={png}", "file://" + html_path],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        os.remove(html_path)
        print("wrote", png)


if __name__ == "__main__":
    sys.exit(main())

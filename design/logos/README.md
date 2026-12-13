# Logo work

Explorations and exports from the logo session. The shipped brand is the lockup in
`surfaced-loader/` (lavender tile with the purple S, then "urfaced"), matching the
logo reveal video; the app's loading screen (`web/src/Loader.tsx`) uses it.

| Path | What |
| --- | --- |
| `surfaced-loader/` | Full lockup (SVG, PNG, on warm white or transparent) and the standalone loader page |
| `loader-frames.png` | Loader animation frames: tile, S surfacing, word wipe, progress line |
| `surfaced-tidal/` | Tidal S kit (navy/aqua): primary, horizontal, app icon, light, mono. Rebuild: `python3 make_tidal.py` |
| `surfaced-s/` | Four S colour and font pairings (tidal, sunrise, electric, calm). Rebuild: `python3 make_s.py` |
| `surfaced-export/`, `surfaced-logos.*` | First round of concepts in the Seora palette |

The scripts render PNGs with headless Google Chrome and load fonts from Google Fonts.

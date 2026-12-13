/**
 * Loading screen: the full Surfaced lockup (lavender tile with the purple S,
 * then "urfaced") built up the way the logo reveal ends, while a report loads.
 * Tile rises in, the S surfaces out of it, the word wipes in, then a progress
 * line runs under the wordmark. Styles: `.ld-*` in styles.css. Colours are the
 * reveal video's final frame. Under reduced motion the global rule in
 * styles.css stops every animation, so the finished lockup shows still.
 */
export function Loader({ label = "Loading your report" }: { label?: string }) {
  return (
    <div className="ld" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {/* Proportions from the reveal: tile 270, word from 290 to 1249, shared baseline 236. */}
      <svg className="ld-mark" viewBox="-30 -30 1320 360" aria-hidden="true">
        <defs>
          <clipPath id="ld-tile"><rect width="270" height="270" rx="8" /></clipPath>
          <clipPath id="ld-track"><rect x="290" y="300" width="959" height="6" rx="3" /></clipPath>
          <filter id="ld-soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="10" /></filter>
        </defs>
        <ellipse className="ld-shadow" cx="135" cy="282" rx="128" ry="12" fill="#60379e" opacity=".18" filter="url(#ld-soft)" />
        <g className="ld-tile">
          <rect width="270" height="270" rx="8" fill="#d1c4e9" />
          <g clipPath="url(#ld-tile)">
            <text className="ld-s" x="135" y="236" textAnchor="middle" fill="#60379e">S</text>
          </g>
        </g>
        <text className="ld-word" x="290" y="236" textLength="959" lengthAdjust="spacingAndGlyphs" fill="#343230">urfaced</text>
        <g className="ld-track">
          <rect x="290" y="300" width="959" height="6" rx="3" fill="#d1c4e9" />
          <g clipPath="url(#ld-track)"><rect className="ld-bar" x="290" y="300" width="300" height="6" rx="3" fill="#60379e" /></g>
        </g>
      </svg>
    </div>
  );
}

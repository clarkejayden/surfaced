# UI polish checklist (run before publishing)

Prompted by a reel on design polish tips to give Claude before you publish (@charles.unemployed, Dec 2026). The reel's own list is only in the video, so this is our version of the standard checklist. Each item says where it lives in the site.

| # | Check | Status | Where |
|---|---|---|---|
| 1 | Headlines wrap in balanced lines (`text-wrap: balance`) | Done | `styles.css`, Polish pass |
| 2 | Paragraphs avoid one-word last lines (`text-wrap: pretty`) | Done | same |
| 3 | Numbers that change or line up use tabular digits | Done | same |
| 4 | Visible focus ring for keyboard users only (`:focus-visible`, brand violet) | Done | same |
| 5 | Press feedback on every button (scale 0.97), plus the JS spring | Done | same + `motion.ts` `tactile` |
| 6 | Hover effects only on devices with a real pointer | Done | `@media (hover: none)` |
| 7 | Brand-coloured text selection and input caret | Done | `::selection`, `caret-color` |
| 8 | Anchor links land below the sticky bar | Done | `scroll-margin-top` |
| 9 | Correct cursors; disabled buttons look and act disabled | Done | Polish pass |
| 10 | Images never overflow; hero image loads first (`fetchpriority="high"`), others lazily | Done | `Start.tsx` `Ill` |
| 11 | `color-scheme: light` so native controls match | Done | Polish pass |
| 12 | Reduced motion respected everywhere (no smooth scroll, transitions or marquee) | Done | Polish pass + `motion.ts` |
| 13 | Mobile inputs at 16px, so iPhones don't zoom on tap | Done | `@media (max-width: 860px)` |
| 14 | Touch targets at least 44px tall on mobile | Done | same |
| 15 | Link previews: Open Graph and Twitter tags with a 1200×630 image | Done | `web/index.html`, `web/public/og.png` |
| 16 | Browser theme colour and canonical URL | Done | `web/index.html` |
| 17 | Loading, empty and error states for every async view | Already in place | report skeleton, "Unknown report", simulator errors |

When the domain changes, update `og:url`, `og:image` and `canonical` in `web/index.html`. When the hero changes, regenerate `og.png` with a 1200×630 screenshot of the home page.

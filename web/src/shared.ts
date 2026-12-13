/**
 * Helpers shared by the React dashboard and the legacy start page: engine
 * names, number formatting, and the app's line icons (24px grid).
 */
import type { Count, FixView, Insight } from "../../src/pipeline/dashboard.js";

export const ENGINE: Record<string, string> = { google_ai_mode: "Google AI Mode", chatgpt: "ChatGPT" };

export const pct = (c: Count) => (c.rate === null ? "–" : `${Math.round(c.rate * 100)}%`);
export const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export function verdict(rate: number | null): { word: string; line: string } {
  if (rate === null) return { word: "Not measured", line: "No answers came back to score." };
  if (rate === 0) return { word: "Not recommended yet", line: "AI doesn't suggest you yet when guests ask what's nearby." };
  if (rate < 0.2) return { word: "Rarely recommended", line: "Most of the time, AI sends guests somewhere else." };
  if (rate < 0.4) return { word: "Sometimes recommended", line: "You're in the conversation, but not the first name AI reaches for." };
  if (rate < 0.6) return { word: "Often recommended", line: "AI suggests you regularly. A few gaps are worth closing." };
  return { word: "A local favourite", line: "AI recommends you in most answers. Keep your facts fresh." };
}


// ---------------------------------------------------------------------------
// Icons: simple line icons on a 24px grid, drawn here.

export const ICON: Record<string, string> = {
  // A four-point sparkle (the old eight rays read as a loading spinner).
  spark: '<path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z" stroke-linejoin="round"/><path d="M18.5 3.5v3M17 5h3"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  rank: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r=".8"/><circle cx="4.5" cy="12" r=".8"/><circle cx="4.5" cy="18" r=".8"/>',
  quote: '<path d="M5 17c0-4 1-7 5-9M14 17c0-4 1-7 5-9"/><path d="M5 17h4v-4H5zM14 17h4v-4h-4z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.2v.3"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
};
export const icon = (name: string, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] ?? ICON.spark}</svg>`;

export function fixIcon(f: FixView): string {
  const t = `${f.title} ${f.where}`.toLowerCase();
  if (/hour|late|open|time/.test(t)) return "clock";
  if (/menu|dish|price/.test(t)) return "list";
  if (/list|guide|press|editor|article/.test(t)) return "quote";
  if (/review|rating/.test(t)) return "star";
  if (/google|profile|map/.test(t)) return "pin";
  if (/site|website|page|schema/.test(t)) return "globe";
  return "spark";
}

export const INSIGHT_ICON: Record<Insight["kind"], string> = {
  never_named: "alert",
  top_rival: "rank",
  cited_lists: "quote",
  own_site: "globe",
  engine_gap: "swap",
};

/** The Surfaced wordmark: the S sits in its lavender tile (logo: web/public/media/surfaced.jpg). */

export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

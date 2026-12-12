/**
 * Paragraph tracing: for a claim in an AI answer, find the exact paragraph of
 * a source page it most likely came from. AI Mode hands us the quoted passage
 * for each citation; for ChatGPT (or to go beyond the quote) we fetch the
 * cited page through String and score its paragraphs against the claim.
 *
 * Deterministic on purpose: token overlap, no LLM. 2b uses the result as
 * evidence for the `outdated` and `conflated` accuracy labels.
 */
import { normalize } from "../scoring/match.js";

export interface TracedParagraph {
  url: string;
  paragraph: string;
  /** 0..1, share of the claim's content words found in the paragraph. */
  score: number;
}

const STOP = new Set(
  "a an the and or of in on at to for with from by is are was were be it its this that these those as near best good great top our your their you we they i".split(
    " ",
  ),
);

export function contentWords(text: string): string[] {
  return normalize(text)
    .replace(/[^a-z0-9:$ ]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** Split Markdown into readable paragraphs (list items count as their own paragraph). */
export function splitParagraphs(markdown: string): string[] {
  return markdown
    .split(/\n\s*\n|\n(?=\s*(?:[-*+]|\d+[.)])\s)/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length >= 20 && !/^!\[|^\[[^\]]*\]\([^)]*\)$/.test(p));
}

/**
 * Best paragraph for `claim` across `pages`. With `mustMention`, only
 * paragraphs naming that business (any of its names) count.
 */
export function traceClaim(
  claim: string,
  pages: Array<{ url: string; markdown: string }>,
  mustMention?: string[],
): TracedParagraph | undefined {
  const want = new Set(contentWords(claim));
  if (want.size === 0) return undefined;
  const names = (mustMention ?? []).map(normalize).filter(Boolean);
  let best: TracedParagraph | undefined;
  for (const page of pages) {
    for (const paragraph of splitParagraphs(page.markdown)) {
      const n = normalize(paragraph);
      if (names.length && !names.some((name) => n.includes(name))) continue;
      const have = new Set(contentWords(paragraph));
      let hit = 0;
      for (const w of want) if (have.has(w)) hit++;
      const score = hit / want.size;
      if (!best || score > best.score || (score === best.score && paragraph.length < best.paragraph.length)) {
        best = { url: page.url, paragraph, score };
      }
    }
  }
  return best && best.score > 0 ? best : undefined;
}

/** The sentence or list item of an answer that names a business, for showing "what AI said". */
export function sentenceNaming(text: string, names: string[]): string | undefined {
  const wanted = names.map(normalize).filter(Boolean);
  const pieces = text
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z*-])/)
    .map((s) => s.replace(/^[-*+]\s+|^\d+[.)]\s+/, "").trim())
    .filter(Boolean);
  return pieces.find((p) => wanted.some((w) => normalize(p).includes(w)));
}

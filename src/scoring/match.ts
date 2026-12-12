import type { Business } from "../shared/types.js";

/** Lowercase, strip accents, unify "&"/"and" and apostrophes, collapse spaces. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/&/g, " and ")
    .replace(/\s+/g, " ")
    .trim();
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Business ids named in the text, in order of first mention.
 * Matches the name and every alias on word boundaries, so "Da Capo" and
 * "Da Capo Ristorante" both count, but "Capo" alone does not.
 */
export function findMentions(text: string, businesses: Business[]): string[] {
  const haystack = normalize(text);
  const firstIndex: Array<[string, number]> = [];

  for (const b of businesses) {
    let best = Infinity;
    for (const name of [b.name, ...b.aliases]) {
      const needle = normalize(name);
      if (!needle) continue;
      const re = new RegExp(`(^|[^a-z0-9])${escape(needle)}(?=$|[^a-z0-9])`);
      const m = re.exec(haystack);
      if (m) best = Math.min(best, m.index + m[1]!.length);
    }
    if (best !== Infinity) firstIndex.push([b.id, best]);
  }

  return firstIndex.sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

/** True when the URL's host is one of the business's domains or a subdomain of one. */
export function urlBelongsTo(url: string, business: Business): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }
  return business.domains.some((d) => {
    const domain = d.toLowerCase().replace(/^www\./, "");
    return host === domain || host.endsWith(`.${domain}`);
  });
}

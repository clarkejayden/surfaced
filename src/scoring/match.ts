import type { AmbiguousNameRule, Business } from "../shared/types.js";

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
    const ambiguous = new Set((b.ambiguous?.names ?? []).map(normalize));
    for (const name of [b.name, ...b.aliases]) {
      const needle = normalize(name);
      if (ambiguous.has(needle)) continue;
      if (!needle) continue;
      const re = new RegExp(`(^|[^a-z0-9])${escape(needle)}(?=$|[^a-z0-9])`);
      const m = re.exec(haystack);
      if (m) best = Math.min(best, m.index + m[1]!.length);
    }
    if (b.ambiguous) best = Math.min(best, firstAmbiguousMention(haystack, b.ambiguous));
    if (best !== Infinity) firstIndex.push([b.id, best]);
  }

  return firstIndex.sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

const wordBefore = (text: string, at: number) => /([a-z0-9'.-]+)[^a-z0-9]*$/.exec(text.slice(Math.max(0, at - 40), at))?.[1]?.replace(/[.]+$/, "") ?? "";
const wordAfter = (text: string, at: number) => /^[^a-z0-9]*([a-z0-9'-]+)/.exec(text.slice(at, at + 40))?.[1] ?? "";
const hasTerm = (text: string, term: string) =>
  new RegExp(`(^|[^a-z0-9])${escape(normalize(term))}(?=$|[^a-z0-9])`).test(text);

/** Index of the first occurrence of an ambiguous name that the rule accepts, or Infinity. */
export function firstAmbiguousMention(haystack: string, rule: AmbiguousNameRule): number {
  const window = rule.window ?? 100;
  const norm = (xs: string[]) => new Set(xs.map(normalize));
  const [strongAfter, exBefore, exAfter] = [norm(rule.strong_after), norm(rule.exclude_before), norm(rule.exclude_after)];
  let best = Infinity;
  for (const name of rule.names) {
    const needle = normalize(name);
    const re = new RegExp(`(^|[^a-z0-9])${escape(needle)}(?=$|[^a-z0-9])`, "g");
    for (let m = re.exec(haystack); m; m = re.exec(haystack)) {
      const start = m.index + m[1]!.length;
      const end = start + needle.length;
      const near = haystack.slice(Math.max(0, start - window), end + window);
      if (rule.exclude_near.some((t) => hasTerm(near, t))) continue;
      const after = wordAfter(haystack, end);
      const before = wordBefore(haystack, start);
      const ok = strongAfter.has(after) ||
        (!exBefore.has(before) && !exAfter.has(after) && rule.context.some((t) => hasTerm(near, t)));
      if (ok) {
        best = Math.min(best, start);
        break;
      }
    }
  }
  return best;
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

/**
 * Business ids a simulator answer names, in order. The simulator renders each
 * recommendation as `Name — “excerpt” [n]`, where n points into cited_urls. A
 * recommendation counts for a business when its label is one of the business's
 * names (an ambiguous one included) and it cites the business's own site: that
 * is the model picking Quad from joinquad.ai, not "the quad". Everything else
 * goes through findMentions, so ambiguous words in prose keep their strict rule.
 */
export function simulatedMentions(rawText: string, citedUrls: string[], businesses: Business[]): string[] {
  const found = new Map<string, number>();
  const note = (id: string, at: number) => found.set(id, Math.min(found.get(id) ?? Infinity, at));
  const haystack = normalize(rawText);
  for (const id of findMentions(rawText, businesses)) {
    const b = businesses.find((x) => x.id === id)!;
    const at = Math.min(
      ...[b.name, ...b.aliases].map((n) => {
        const m = new RegExp(`(^|[^a-z0-9])${escape(normalize(n))}(?=$|[^a-z0-9])`).exec(haystack);
        return m ? m.index + m[1]!.length : Infinity;
      }),
      b.ambiguous ? firstAmbiguousMention(haystack, b.ambiguous) : Infinity,
    );
    note(id, at);
  }
  let offset = 0;
  for (const line of rawText.split("\n")) {
    const m = /^(.+?) — “[\s\S]*” \[(\d+)\]$/.exec(line);
    const url = m ? citedUrls[Number(m[2]) - 1] : undefined;
    if (m && url) {
      const label = normalize(m[1]!);
      for (const b of businesses) {
        const names = [b.name, ...b.aliases, ...(b.ambiguous?.names ?? [])].map(normalize);
        if (names.includes(label) && urlBelongsTo(url, b)) note(b.id, normalize(rawText.slice(0, offset)).length);
      }
    }
    offset += line.length + 1;
  }
  return [...found].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

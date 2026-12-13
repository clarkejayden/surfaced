// Retrieval experiment. This module knows neither the business registry nor the reference labels.
const generic = new Set("about after also and any are around best can close could does find for from get good great have here how into like many most near nearby need nice off one only other our out recommend recommendations should some than that the their them there these they this those through top use want was were what where which who will with would you your".split(" "));
const words = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) ?? [];
const terms = (text: string) => new Set(words(text).filter(word => word.length >= 3 && !generic.has(word))
  .map(word => word.length > 4 ? word.replace(/ies$/, "y").replace(/(?<!s)s$/, "") : word));

export interface Passage { line: number; part: number; text: string }

const link = /\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)|\[([^\]]+)\]\[[^\]]*\]/g;
const image = /!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g;
const boilerplate = /^(?:skip to|accept all|manage cookies|javascript is disabled|sign (?:in|up)|log in|subscribe|newsletter|cookie (?:settings|consent|policy)|privacy policy|terms (?:of use|and conditions)|all rights reserved|share (?:this|on)|follow us|read more|related (?:articles|stories)|advertisement|sponsored content|home\s*[>|»]|copyright|©|just a moment|access to this page has been denied|please enable js|forbidden|attention required)\b/i;

export function descriptive(text: string): boolean {
  return !boilerplate.test(text) && words(text).length >= 9 && /[.!?](?:["'”’)]*)?(?:\s|$)/.test(text);
}

function splitLine(text: string): string[] {
  const parts = [];
  let rest = text;
  while (rest.length > 460) {
    const end = rest.slice(0, 461).lastIndexOf(" ");
    const cut = end > 0 ? end : 460;
    parts.push(rest.slice(0, cut).replace(/[\uD800-\uDBFF]$/u, ""));
    rest = rest.slice(cut).trimStart();
  }
  return [...parts, rest];
}

export function publisherProse(markdown: string): Passage[] {
  const seen = new Set<string>();
  const passages: Passage[] = [];
  let fence: string | undefined;
  let frontMatter = false;
  for (const [index, original] of markdown.split(/\r?\n/).entries()) {
    const line = original.trim();
    if (line === "---" && (index === 0 || frontMatter)) {
      frontMatter = !frontMatter;
      continue;
    }
    if (frontMatter) continue;
    const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
    if (marker && (!fence || marker[0] === fence[0] && marker.length >= fence.length)) {
      fence = fence ? undefined : marker;
      continue;
    }
    if (fence || /^(?:#+\s|<|\{|\||https?:|www\.)/i.test(line)) continue;
    const noImages = line.replace(image, "");
    if (words(noImages.replace(link, "")).length < 5) continue;
    const clean = noImages.replace(link, (_, inline, reference) => inline ?? reference)
      .replace(/https?:\/\/[^\s>]+/gi, "").replace(/^(?:[-*+] |\d+\. |>\s*)/, "")
      .replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
    if (boilerplate.test(clean)) continue;
    for (const [part, text] of splitLine(clean).entries()) {
      const key = text.toLowerCase();
      if (!descriptive(text) || seen.has(key)) continue;
      seen.add(key);
      passages.push({ line: index + 1, part: part + 1, text });
    }
  }
  return passages;
}

export function selectExcerpt(query: string, markdown: string, budget: number): Passage[] {
  const passages = publisherProse(markdown).filter(passage => passage.text.length <= budget);
  const queryTerms = terms(query);
  const ranked = passages.map((passage, position) => ({
    position, score: [...terms(passage.text)].filter(term => queryTerms.has(term)).length,
    band: Math.floor((passage.line - 1) / 12),
  })).sort((a, b) => b.score - a.score || a.position - b.position);
  const picked = new Set<number>();
  const usedBands = new Set<number>();
  let remaining = budget;
  function take(item: typeof ranked[number]) {
    const cost = passages[item.position]!.text.length + Number(picked.size > 0);
    if (cost > remaining) return;
    remaining -= cost;
    picked.add(item.position);
    usedBands.add(item.band);
  }
  if (ranked.length) take(ranked.find(item => item.position === 0)!);
  for (const item of ranked) if (!usedBands.has(item.band)) take(item);
  for (const item of ranked) if (!picked.has(item.position)) take(item);
  return passages.filter((_, position) => picked.has(position));
}

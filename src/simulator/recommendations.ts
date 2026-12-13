import { findMentions, normalize, urlBelongsTo } from "../scoring/match.js";
import type { Business } from "../shared/types.js";

/** Decode validated simulator output, including results saved before structured scoring. */
export function recommendationLabels(text: string, urls: string[]) {
  if (!text) return [];
  return text.split("\n").map(line => {
    const match = /^(.+?) — “(.*)” \[(\d+)\]$/u.exec(line);
    const url = match && urls[Number(match[3]) - 1];
    if (!match || !url) throw new Error("Invalid frozen recommendation citation");
    return { name: match[1]!, excerpt: match[2]!, url };
  });
}

/** Match the selected label first. A bare ambiguous identity needs its own cited evidence. */
export function recommendedBusinesses(name: string, url: string, evidence: string | ReadonlySet<string>, businesses: Business[]) {
  const direct = new Set(findMentions(name, businesses));
  const label = normalize(name);
  for (const business of businesses) {
    if (!business.ambiguous || direct.has(business.id)) continue;
    const bare = business.ambiguous.names.some(n => normalize(n) === label);
    // Accept an official page title beginning with the name and a title separator as an identity.
    const title = business.ambiguous.names.some(n => [" | ", " · ", " - ", " — ", ": "].some(s => label.startsWith(normalize(n) + s)));
    if (!bare && !title) continue;
    const corroborated = typeof evidence === "string" ? findMentions(evidence, [business]).length > 0 : evidence.has(business.id);
    if (urlBelongsTo(url, business) || corroborated) direct.add(business.id);
  }
  return [...direct];
}

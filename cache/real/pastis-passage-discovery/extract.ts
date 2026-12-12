import assert from "node:assert/strict";
import { canonicalOrganicUrl } from "../../../src/simulator/organic.js";
import type { Snapshot, SnapshotSet } from "../../../src/shared/types.js";
import { compare, sha, type Query } from "./common.js";

export type Venue = {name:string; address:string; category:string; key:string; cardRank:number;
  archive:string; ordinaryKey:string; captureSha:string; capturedAt:string};
export type Page = {url:string; body:string; bodySha:string; captureSha:string; capturedAt:string;
  archive:string; archiveOrder:number; key:string; origins:Array<{intent:string; prompt:string; rank:number}>};
export type Passage = {venue:Venue; sentence:string; text:string; line:number; sentenceIndex:number;
  headingLine:number|null; rawLine:string; rawHeading:string|null; page:Omit<Page,"body">};

export const normalize = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export const includes = (normalized: string, term: string) => (" "+normalized+" ").includes(" "+term+" ");

const excludedHost = /(^|\.)(?:google\.[a-z.]+|bing\.com|maps\.apple\.com|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|yelp\.[a-z.]+|tripadvisor\.[a-z.]+|opentable\.[a-z.]+|resy\.com|foursquare\.com|request\.usestring\.ai)$/i;
export function urlKey(input: string) {
  const canonical = canonicalOrganicUrl(input);
  if (!canonical) return;
  const url = new URL(canonical);
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$|ved$|sa$)/i.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.hostname.replace(/^www\./,"")+url.pathname.replace(/\/+$/,"")+url.search;
}
const challenge = /^(?:just a moment|access (?:to this page |is )?(?:has been )?denied|please enable (?:js|javascript)|forbidden|attention required|verify (?:that )?(?:you are|you're) human|sign in to continue|log in to continue|checking your browser|request blocked|captcha)\b/i;
export function eligiblePage(url: string, body: string) {
  const canonical = canonicalOrganicUrl(url);
  return !!canonical && !excludedHost.test(new URL(canonical).hostname) &&
    !!body.trim() && !challenge.test(body.trimStart().replace(/^[#*\s]+/,""));
}

const nav = /^(?:(?:skip to|accept all|manage cookies|cookie (?:settings|policy|preferences|consent)|privacy policy|terms of (?:use|service)|all rights reserved|sign (?:in|up)|log in|subscribe|newsletter|follow us|contact us|book now|reserve now|show (?:more|less)|read more|write a review|reviews? of|page \d+ of|related (?:posts|articles|links)|table of contents|advertisement|sponsored content|jump to|updated on|last updated|published on)\b|\d+(?:\.\d+)?\s*(?:stars?|reviews?|out of 5)\b)/i;
const description = /\b(?:is|are|has|have|offers|serves|features|includes|comes|sits|located|find|try|order|book|enjoy|get|can|will|with|for|perfect|ideal|known|makes|pairs|menu|seating|tables|room|patio|bar|open|available|specializes|expect)\b/i;
const present = (line: string) => line
  .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g,"")
  .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g,"$1")
  .replace(/\[([^\]]+)\]\[[^\]]*\]/g,"$1")
  .replace(/<[^>]+>/g,"")
  .replace(/(?:\*\*|__|`)/g,"")
  .replace(/\s+/g," ").trim();

function venueMatcher(venues: Venue[]) {
  const first = new Map<string,Venue[]>();
  for (const venue of venues) {
    const token = venue.key.split(" ")[0]!;
    const entries = first.get(token) ?? [];
    entries.push(venue);
    first.set(token,entries);
  }
  return (text: string) => {
    const tokens = normalize(text).split(" ");
    const spans: Array<{start:number; end:number; venue:Venue}> = [];
    for (const [start,token] of tokens.entries()) {
      for (const venue of first.get(token) ?? []) {
        const end = start+venue.key.split(" ").length;
        if (tokens.slice(start,end).join(" ") === venue.key) spans.push({start,end,venue});
      }
    }
    return [...new Set(spans.filter(a=>!spans.some(b=>a!==b && b.start<=a.start && b.end>=a.end))
      .map(span=>span.venue))];
  };
}

export function extract(page: Page, venues: Venue[], descriptors: string[]): Passage[] {
  const matchVenues = venueMatcher(venues);
  const all: Passage[] = [];
  const seen = new Set<string>();
  const {body,...provenance} = page;
  let fence: string | undefined;
  let heading: {venue:Venue; text:string; line:number} | undefined;
  const physicalLines = body.split(/\r?\n/);
  const noComments = body.replace(/<!--[\s\S]*?(?:-->|$)/g, comment=>comment.replace(/[^\r\n]/g,""));
  for (const [index,raw] of noComments.split(/\r?\n/).entries()) {
    const line = index+1;
    const marker = raw.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker && (!fence || (marker[0] === fence[0] && marker.length >= fence.length))) {
      fence = fence ? undefined : marker;
      heading = undefined;
      continue;
    }
    if (fence || /^\s*(?:!\[|\||>|\[[^\]]+\]:)/.test(raw)) continue;
    const h = raw.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/)?.[1];
    const clean = present(h ?? raw).replace(/^[-*+]\s+/,"");
    if (h) {
      const key = normalize(clean.replace(/^\d+[.)]\s+/,""));
      const venue = matchVenues(clean).find(candidate=>candidate.key===key);
      heading = venue ? {venue,text:clean,line} : undefined;
      continue;
    }
    const named = matchVenues(clean);
    if (heading && (line-heading.line>8 || named.some(venue=>venue.key!==heading?.venue.key))) heading = undefined;
    if (!clean || nav.test(clean) || challenge.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    for (const [sentenceIndex,part] of clean.split(/(?<=[.!?])\s+/).entries()) {
      const sentence = part.trim();
      const normalized = normalize(sentence);
      if (sentence.length<45 || sentence.length>500 || normalized.split(" ").length<8 ||
          !description.test(sentence) || nav.test(sentence) ||
          !descriptors.some(term=>includes(normalized,term))) continue;
      const matches = matchVenues(sentence);
      if (matches.length>1 || (!matches.length && !heading)) continue;
      const inherited = matches.length ? undefined : heading;
      const text = inherited ? inherited.text+" — "+sentence : sentence;
      if (text.length>600) continue;
      all.push({venue:matches[0] ?? inherited!.venue,sentence,text,line,sentenceIndex,
        headingLine:inherited?.line ?? null,rawLine:physicalLines[index]!,
        rawHeading:inherited ? physicalLines[inherited.line-1]! : null,page:provenance});
    }
  }
  return all;
}

const host = (url: string) => new URL(url).hostname.replace(/^www\./,"");
export function select(query: Query, original: Snapshot[], passages: Passage[]) {
  const terms = [...new Set(query.terms.map(normalize))];
  const prior = original.map(source=>normalize(source.markdown));
  const rank = passages.flatMap(passage=>{
    const sentence = normalize(passage.sentence);
    const matched = terms.filter(term=>includes(sentence,term));
    if (!matched.length || prior.some(source=>includes(source,sentence))) return [];
    const intent = passage.page.origins.filter(origin=>origin.intent===query.intent);
    return [{passage,matched,sameIntent:Number(intent.length>0),
      rank:Math.min(...(intent.length?intent:passage.page.origins).map(origin=>origin.rank)),
      key:urlKey(passage.page.url)!}];
  });
  rank.sort((a,b)=>b.matched.length-a.matched.length || b.sameIntent-a.sameIntent ||
    a.passage.page.archiveOrder-b.passage.page.archiveOrder || a.rank-b.rank || compare(a.key,b.key) ||
    compare(a.passage.venue.key,b.passage.venue.key) || a.passage.line-b.passage.line ||
    a.passage.sentenceIndex-b.passage.sentenceIndex);
  const selected: typeof rank = [];
  for (const item of rank) {
    if (selected.some(other=>item.key===other.key ||
      item.passage.venue.key===other.passage.venue.key ||
      host(item.passage.page.url)===host(other.passage.page.url))) continue;
    selected.push(item);
    if (selected.length===3) break;
  }
  return selected;
}

export function extend(base: SnapshotSet, queryList: Query[], passages: Passage[]) {
  const treatment = structuredClone(base);
  treatment.id += "-passages";
  const appended: string[] = [];
  const decisions = [];
  for (const query of queryList) {
    const before = base.context[query.id]!;
    const original = before.map(id=>base.snapshots[id]!);
    const chosen = select(query,original,passages);
    const after = [...before];
    for (const {passage,key} of chosen) {
      const idx = original.findIndex(source=>urlKey(source.url)===key);
      if (idx<0) {
        const id = sha(JSON.stringify([query.id,"passage",passage.page.url,passage.venue.key]));
        treatment.snapshots[id] = {id,url:passage.page.url,kind:"publisher",
          fetched_at:passage.page.capturedAt,markdown:passage.text};
        appended.push(id);
        after.push(id);
      } else {
        const previous = original[idx]!;
        assert.equal(after[idx],previous.id);
        const id = sha(JSON.stringify([previous.id,"passage",passage.text]));
        treatment.snapshots[id] = {...previous,id,markdown:previous.markdown+"\n\n"+passage.text};
        after[idx] = id;
      }
    }
    treatment.context[query.id] = after;
    decisions.push({prompt:query.id,selected:chosen.map(item=>({...item,textSha:sha(item.passage.text),
      extended:original.some(source=>urlKey(source.url)===item.key)}))});
  }
  return {treatment,appended,decisions};
}

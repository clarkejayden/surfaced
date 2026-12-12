// This module takes a question, its own ordinary result/card metadata and visible
// publisher bytes. It has no registry, audit, cross-query venue list or file access.
import { canonicalOrganicUrl } from "../../../src/simulator/organic.js";
import { normalize } from "../pastis-passage-discovery/extract.js";

export type Card = { rank:number; name:string; address?:string; url?:string };
export type Result = { rank:number; url:string; title?:string; snippet?:string };
export type Destination = { channel:"organic"|"card"; rank:number; url:string; title:string; card?:Card };
type Feature = [string, RegExp, RegExp];

// Each entry names the narrow fact a passage may support. For example a dish
// match on a budget question never establishes its price.
const features: Feature[] = [
  ["walk-ins", /walk.in/, /walk.ins? (?:are )?(?:welcome|accepted)|accepts? walk.ins?/i],
  ["patio", /patio/, /\bpatio\b/i], ["dessert", /dessert/, /\bdesserts?\b/i],
  ["bar seating", /bar seats/, /bar seat(?:s|ing)|seats? at (?:the|our) bar/i],
  ["Sunday dinner", /sunday night/, /sunday (?:night|dinner)|dinner on sundays?/i],
  ["pre-theater service", /before a show|before a little island show/, /pre.theat(?:er|re)|pre.show (?:menu|dinner)/i],
  ["breakfast price", /under \$15 breakfast/, /(?:breakfast.{0,26}\$(?:[1-9]|1[0-4])(?:\.\d{2})?(?![\d.])|\$(?:[1-9]|1[0-4])(?:\.\d{2})?(?![\d.]).{0,20}breakfast)/i],
  ["dumplings", /dumpling/, /\bdumplings?\b/i], ["burger", /burger/, /\bburgers?\b/i],
  ["budget dish", /budget.friendly dinner/, /\b(?:affordable|inexpensive|budget.friendly) (?:dinners?|entrees?|meals?|menu)\b/i],
  ["late service", /after 9 pm|after midnight/, /(?:serves?|open) (?:food )?(?:until|till|past) (?:midnight|(?:1[012]|[1-3])(?::\d\d)?\s*(?:pm|am|p\.m\.|a\.m\.))/i],
  ["vegetarian options", /vegetarian/, /\bvegetarian (?:meals?|menu|dishes|options|sandwich|entrees?)\b/i],
  ["family style", /family.style/, /\bfamily.style\b/i], ["private room", /private room/, /\bprivate (?:dining )?room\b/i],
  ["family dining", /kids and grandparents/, /kids.? menu|children.s menu|family.friendly dining/i],
  ["vegan options", /vegan/, /\bvegan (?:options?|menu|dishes|entrees?|meals?)\b/i],
  ["group dining", /birthday dinner|drinks for a group/, /group (?:dining|bookings|reservations|seating)|large parties|private (?:dining|events)/i],
  ["sushi", /sushi/, /\bsushi\b/i], ["soup and sandwich", /soup and sandwich/, /\bsoup and (?:a )?sandwich/i],
  ["pickup", /takeout|takeaway|pick.?up|preorder|to go/, /\b(?:takeout|take.out|takeaway|pick.up|pickup|order ahead|preorder)\b/i],
  ["counter service", /counter service/, /counter service|order at (?:the|our) counter/i],
  ["martini", /martini/, /\bmartinis?\b/i], ["wine service", /wine bars?/, /wine (?:list|bar)|wines? by the glass/i],
  ["mocktails", /mocktails?/, /\bmocktails?\b|non.alcoholic cocktails?/i], ["draft beer", /draft beer/, /(?:draft|draught) beers?|beers? on tap/i],
  ["live jazz", /live jazz/, /\blive jazz\b/i], ["omakase", /omakase/, /\bomakase\b/i],
  ["candlelight", /candlelit/, /candlelit|candlelight|lit by candles/i], ["booth seating", /booth/, /booth(?:s| seating)?\b|banquette seating/i],
  ["dancing", /dancing/, /dance floor|dinner and dancing/i], ["steak", /steak dinner/, /\b(?:steaks?|ribeye|sirloin|porterhouse)\b/i],
  ["ramen", /ramen/, /\bramen\b/i], ["falafel wrap", /falafel wraps?/, /falafel wraps?/i],
  ["bagel", /bagel/, /\bbagels?\b/i], ["food truck", /food trucks?/, /food (?:truck|cart)\b/i],
  ["happy-hour food", /discounted food/, /happy.hour (?:food|bites|snacks)|(?:discounted|half.price) (?:food|appetizers)/i],
  ["empanada", /empanada/, /\bempanadas?\b/i], ["step-free entrance", /step.free entrance/, /(?:step.free|wheelchair.accessible) entrance/i],
  ["fixed-price dinner", /fixed.price dinner/, /(?:prix fixe|fixed.price|set) (?:dinner|menu)/i],
  ["kosher", /kosher/, /\bkosher (?:menu|restaurant|food|kitchen|certif\w*)\b/i],
  ["seafood tower", /seafood tower/, /seafood towers?/i], ["game screenings", /watch a knicks game/, /(?:shows?|airs?|screens?) (?:the |live )?(?:knicks|nba|basketball) games?/i],
  ["outside cake", /bring its own celebration cake/, /(?:allows?|welcomes?|accepts?) (?:an? |your )?(?:outside|own|birthday) cakes?|cake.cutting fee/i],
  ["pho", /bowl of pho/, /\bph[oở]\b/iu], ["gluten-free menu", /gluten.free/, /gluten.free (?:menu|options|dishes)|allergens? (?:are )?(?:listed|marked)/i],
  ["afternoon meals", /3:30/, /all.day (?:menu|dining|lunch)|lunch until (?:[4-9](?::\d\d)?\s*pm)/i],
  ["quiche", /quiche/, /\bquiches?\b/i], ["dog seating", /with my dog/, /dog.friendly (?:patio|seating)|dogs (?:are )?(?:welcome|allowed) on (?:our|the) patio/i],
  ["mezcal flight", /mezcal flight/, /mezcal flights?|flights? of mezcal/i],
  ["frozen drinks", /frozen drink/, /frozen (?:cocktails?|drinks?|margaritas?|daiquiris?)/i],
  ["billiards", /play pool/, /pool tables?|billiards/i], ["cider by the glass", /cider by the glass/, /ciders? by the glass|glass of cider/i],
  ["fireplace", /fireplace/, /\bfireplaces?\b/i], ["lobby bar", /hotel lobby/, /\blobby bar\b|bar in (?:our|the) (?:hotel )?lobby/i],
];

export function urlIdentity(input?:string) {
  const safe = canonicalOrganicUrl(input);
  if (!safe) return;
  const url = new URL(safe);
  for (const key of [...url.searchParams.keys()]) if (/^(?:utm_|gclid$|fbclid$|y_source$)/i.test(key)) url.searchParams.delete(key);
  // Keep scheme, path, branch, meaningful parameters and their order.
  return url.href;
}
const excluded = /(^|\.)(?:google\.[a-z.]+|bing\.com|apple\.com|usestring\.ai|goo\.gl|facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|yelp\.[a-z.]+|tripadvisor\.[a-z.]+|opentable\.[a-z.]+|resy\.com|foursquare\.com|reddit\.com|pinterest\.[a-z.]+|lemon8-app\.com|doordash\.com|grubhub\.com|ubereats\.com|seamless\.com|toasttab\.com|clover\.com|order\.online|linktr\.ee)$/i;
export const eligible = (url?:string) => {
  const value = urlIdentity(url);
  return value && !excluded.test(new URL(value).hostname) ? value : undefined;
};
export function plan(results:Result[], cards:Card[], cardRanks:Set<number>) {
  const organic:Destination[] = results.filter(r=>r.rank>=1 && r.rank<=8 && eligible(r.url))
    .map<Destination>(r=>({channel:"organic",rank:r.rank,url:r.url,title:r.title??""})).sort((a,b)=>a.rank-b.rank);
  const sites:Destination[] = cards.filter(c=>c.rank>=1 && c.rank<=3 && cardRanks.has(c.rank) && c.name && c.address && eligible(c.url))
    .map<Destination>(c=>({channel:"card",rank:c.rank,url:c.url!,title:c.name,card:c})).sort((a,b)=>a.rank-b.rank);
  const selected:Destination[] = [];
  for (const src of [...organic.slice(0,1),...sites.slice(0,1),...organic.slice(1),...sites.slice(1)]) {
    if (!selected.some(s=>urlIdentity(s.url)===urlIdentity(src.url))) selected.push(src);
    if (selected.length===3) break;
  }
  return selected;
}

const links = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/giu;
const visible = (raw:string) => raw.replace(/!\[[^\]]*\]\([^)]*\)/g,"")
  .replace(/\[([^\]]+)\]\([^)]*\)/g,"$1").replace(/\*\*|__/g,"").trim().replace(/\s+/g," ");
const tokens = (s:string) => normalize(s).split(" ");
function brandMatches(name:string,url:string) {
  if (!eligible(url) || !/^[\p{Lu}\d]/u.test(name) || name.length>72) return false;
  const brand = tokens(name).join("").replace(/^the/,"");
  if (brand.length<4 || /^(home|welcome|menu|restaurant|dinner|lunch|drinks|cocktails|bar|cafe|newyork|contact|reservations|grill|aboutus|ourstory)$/.test(brand)) return false;
  const host = new URL(url).hostname.replace(/^www\./,"").split(".");
  if (host.length!==2) return false;
  return [brand,"the"+brand,brand+"nyc",brand+"newyork",brand+"restaurant",brand+"bar"].includes(host[0]!.replace(/-/g,""));
}
export const ownerTitle = (src:Destination) => src.title.split(/\s+[|–—-]\s+|\s*\|\s*/).map(s=>s.trim()).find(name=>brandMatches(name,src.url));
const refused = /\b(?:no|not|never|cannot|without|except|closed|discontinued|formerly|used to|used for|no longer|wish|wishes|would|might|could|maybe|if|planned|planning|rumou?red|unavailable|unfortunately|nearby|neighbors?|neighbours?|near|across from|next door|next to|down the street|walk to|unlike|despite|instead|other venues?|other restaurants?|competitor|recommend(?:s|ed)?|elsewhere|but|whereas|while|photos? of|pictures? of|looking for|inspired by)\b|n['’]t\b|[?;…]|\.\.\.|https?:|\[[^\]]*\]|<[^>]+>/i;
const boiler = /^(?:skip to|sign in|subscribe|related\b|book now|reserve now|read more|reviews?\b|sponsored\b|cookie\b|directions\b|privacy\b|navigation\b|menu\s*$|share\b|contact us|advertisement|see also|more like this)/i;
export const challenge = /^(?:just a moment|access (?:to this page )?(?:has been )?denied|please enable|forbidden|attention required|verify (?:that )?you|checking your browser|captcha)\b/i;
const action = /^(?:is|are|offers?|serves?|features?|has|have|includes?|accepts?|welcomes?|specializes? in|pours?|hosts?|allows?|provides?|makes?|stocks?)\s+/i;
// Only count a direct object or predicate. A venue offering a guide to a dish,
// a view of a patio or transport to another restaurant is insufficient.
function supports(predicate:string, term:RegExp) {
  const match=term.exec(predicate);
  if (!match) return false;
  const tail=predicate.slice(match.index+match[0].length);
  if (/^[-\s]+(?:free|themed|flavou?red|glasses|glassware|classes|workshops|recipes|posters|photos|merchandise)\b/i.test(tail)) return false;
  if (match.index===0) return true;
  const before=predicate.slice(0,match.index).replace(action,"").trim().toLowerCase();
  return !before || /^(?:(?:a|an|the|our|its|their|both|several|signature|classic|house|daily|fresh|handmade|seasonal|heated|outdoor|covered|full|private|dedicated|special|traditional|small|large|extensive|wide|selection|range|variety|of|delicious|frozen|local|craft|on|with)\s*)+$/.test(before);
}
const localSubject = /^(?:we|our (?:restaurant|menu|bar|kitchen|patio|dining room)|the (?:restaurant|menu|bar|kitchen|patio|dining room)|this (?:restaurant|bar|spot)|it)\s+/i;
function addressAppears(address:string,body:string) {
  const normalizeAddress = (s:string) => normalize(s).replace(/\b(street|avenue|road|west|east)\b/g,x=>
    ({street:"st",avenue:"ave",road:"rd",west:"w",east:"e"})[x]!);
  const street = normalizeAddress(address.split(",")[0]??"");
  return /^\d+[a-z]?\s+\S+\s+/.test(street) && (" "+normalizeAddress(body)+" ").includes(" "+street+" ");
}
// A menu entry or a labeled amenity can carry a specific fact without a
// narrative sentence. Accept only enumerated values, under an authenticated
// venue heading (or a single-location official menu).
const menuItems:Record<string,RegExp>={
  martini:/^(?:classic |dry |dirty |espresso )?martinis?$/i, mocktails:/^(?:seasonal |signature )?mocktails?$/i,
  "draft beer":/^(?:draught|draft) beers?$/i, "mezcal flight":/^mezcal flights?$/i,
  "seafood tower":/^(?:grand |petite )?seafood tower$/i, "falafel wrap":/^falafel wrap$/i,
  empanada:/^(?:(?:chicken|beef|cheese|vegetable) )?empanadas?$/i,
  dumplings:/^(?:(?:pork|chicken|vegetable|steamed|fried) )?dumplings?$/i,
  quiche:/^quiche(?: lorraine)?$/i, ramen:/^(?:(?:shoyu|miso|tonkotsu) )?ramen$/i,
  "fixed-price dinner":/^(?:prix fixe|fixed.price) dinner$/i,
};
const amenities:Record<string,RegExp>={
  patio:/^(?:outdoor seating|seating): (?:patio|outdoor patio)$/i,
  "step-free entrance":/^entrance: (?:step.free|wheelchair.accessible)$/i,
  pickup:/^(?:service options?: (?:takeout|pickup)|(?:takeout|pickup): (?:yes|available))$/i,
  "bar seating":/^bar seating: (?:yes|available)$/i,
  "private room":/^private dining room: (?:yes|available)$/i,
};
const menuHeading=/^(?:menu|dinner menu|lunch menu|food menu|drinks|drink menu|cocktails|cocktail menu|beverages|starters|appetizers|entrees|desserts)$/i;
export type Hit = { name:string; anchor:string; line:number; anchorLine:number|null; features:string[]; sentence:string; text:string };
export function extract(question:string,src:Destination,cards:Card[],body:string,kind:"page"|"snippet"="page", otherOwners:string[]=[]):Hit[] {
  if (!body || challenge.test(body.trimStart().replace(/^[#*\s]+/,""))) return [];
  const active = features.filter(([,trigger])=>trigger.test(question.toLowerCase()));
  if (!active.length) return [];
  // Preserve physical line numbers and reset attribution across hidden blocks.
  const mask=(s:string)=>s.split("\n").map(()=>"---").join("\n");
  const content=body.replace(/<!--[\s\S]*?(?:-->|$)/g,mask)
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,mask)
    .replace(/^---[ \t]*\r?\n[\s\S]*?(?:\r?\n---[ \t]*(?=\r?$)|$(?![\s\S]))/m,(s,offset)=>offset===0?mask(s):s);
  const lines=content.split(/\r?\n/);
  let codeFence:string|undefined;
  const identityLines=lines.map(raw=>{
    const marker=raw.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!codeFence) codeFence=marker;
      else if (marker[0]===codeFence[0] && marker.length>=codeFence.length) codeFence=undefined;
      return "";
    }
    return codeFence || /^(?: {4}|\t|\s*>|\s*!\[|\s*<)/.test(raw) ? "" : visible(raw);
  });
  const rendered=identityLines.join("\n");
  if (src.card) {
    const address=src.card.address;
    if (!address || !brandMatches(src.card.name,src.url)) return [];
    const zip=address.match(/\b\d{5}\b/)?.[0];
    const addresses=identityLines.flatMap((line,i)=>addressAppears(address,line)?[line+" "+(identityLines[i+1]??"")]:[]);
    if (!addresses.length || addresses.some(loc=>!/\b(?:new york(?: city)?|nyc)\b/i.test(loc) && !(zip && tokens(loc).includes(zip)))) return [];
  }
  const names = [...new Set([...cards.map(c=>c.name.trim()),...otherOwners].filter(x=>normalize(x).length>=4))];
  const title = ownerTitle(src);
  if (title && !names.includes(title)) names.push(title);
  const hits:Hit[] = [];
  let section:{name:string; text:string; at:number}|undefined;
  let fence:string|undefined;
  // A host alone cannot attribute a menu to a particular branch. Bind the
  // displayed brand to a nearby street address and reject multi-address menus.
  const streets=rendered.match(/\b\d{1,5}\s+(?:(?:W(?:est)?|E(?:ast)?)\.?\s+)?(?:[\w'-]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd)\b/gi)??[];
  if (src.card && (!streets.length || streets.some(a=>!addressAppears(src.card!.address!,a)))) return [];
  const officialName=src.card?.name;
  const brandLine=officialName ? identityLines.findIndex((label,i)=>normalize(label.replace(/^#+\s*/,""))===normalize(officialName) &&
    addressAppears(src.card!.address!,identityLines.slice(Math.max(0,i-6),i+7).join(" "))) : -1;
  let menu:{name:string;brandLine:number;at:number;label:string}|undefined;
  for (const [index,raw] of lines.entries()) {
    const line=index+1, trimmed=raw.trim();
    if (!trimmed) continue;
    if (/^(?: {4}|\t)/.test(raw)) { section=undefined; menu=undefined; continue; }
    const marker=trimmed.match(/^(`{3,}|~{3,})/)?.[1];
    if (marker) {
      if (!fence) fence=marker;
      else if (marker[0]===fence[0] && marker.length>=fence.length) fence=undefined;
      section=undefined; menu=undefined; continue;
    }
    if (fence) continue;
    const heading=trimmed.match(/^#{1,6}\s+(.+?)\s*#*$/)?.[1] ?? trimmed.match(/^\*\*([^*]+)\*\*$/)?.[1];
    const clean=visible(trimmed);
    const label=clean.replace(/^#{1,6}\s+|^[-*+]\s+/,"").replace(/\s+(?:[|–—-]\s*)?\$\d+(?:\.\d{2})?$/,"").trim();
    if (kind==="page" && menu && line-menu.at<=8 && !refused.test(clean) && !trimmed.includes("](") && !trimmed.startsWith(">")) {
      const matched=active.filter(([f])=>menuItems[f]?.test(label)).map(([f])=>f);
      if (matched.length) {
        hits.push({name:menu.name,anchor:"official menu",anchorLine:menu.brandLine,line,features:matched,sentence:clean,
          text:menu.name+" — "+menu.label+" — "+clean.replace(/^#{1,6}\s+|^[-*+]\s+/,"")});
        continue;
      }
    }
    if (section && line-section.at<=6 && kind==="page" && !refused.test(clean)) {
      const matched=active.filter(([f])=>amenities[f]?.test(clean)).map(([f])=>f);
      if (matched.length) {
        hits.push({name:section.name,anchor:"section field",anchorLine:section.at,line,features:matched,sentence:clean,text:section.text+" — "+clean});
        continue;
      }
    }
    if (heading!==undefined) {
      menu=brandLine>=0 && officialName && menuHeading.test(visible(heading)) ?
        {name:officialName,brandLine:brandLine+1,at:line,label:visible(heading)} : undefined;
      section=undefined;
      const label=visible(heading).replace(/^\d+[.)]\s+/,"");
      if (kind==="snippet" || boiler.test(label)) continue;
      const linked=[...heading.matchAll(links)].some(([,name,url])=>name===label && brandMatches(label,url!));
      if ((names.some(n=>normalize(n)===normalize(label)) || linked) && (!src.card || normalize(src.card.name)===normalize(label))) {
        section={name:label,text:label,at:line};
      }
      continue;
    }
    menu=undefined;
    if (line-(section?.at??line)>6 || /^\s*(?:[-*+]\s|\d+[.)]\s|>|\||!\[|\[\^?[^\]]+\]:|<|[-=_]{3,}$)/.test(raw)
      || /^\[[^\]]+\]\([^)]*\)$/.test(trimmed) || boiler.test(clean) || !/[.!?]["'”’)]?$/.test(clean)) {
      section=undefined; continue;
    }
    // Unknown narrative subjects end a section even if the next sentence could stand alone.
    const subjects=section ? [section.name,...names] : names;
    for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
      if (sentence.length<18 || sentence.length>400 || !/[.!]["'”’)]?$/.test(sentence) || refused.test(sentence)) {
        section=undefined; continue;
      }
      const explicit=subjects.find(name=>sentence.startsWith(name+" ") && action.test(sentence.slice(name.length).trimStart()));
      const subject=sentence.match(localSubject)?.[0];
      const inherited=!explicit && section && subject && action.test(sentence.slice(subject.length)) ? section : undefined;
      const name=explicit??inherited?.name;
      if (!name || (src.card && normalize(name)!==normalize(src.card.name))) { section=undefined; continue; }
      if (section && normalize(name)!==normalize(section.name)) section=undefined;
      const predicate=sentence.slice(explicit ? explicit.length : subject!.length).trim();
      if (names.some(n=>normalize(n)!==normalize(name) && (" "+normalize(predicate)+" ").includes(" "+normalize(n)+" ")) ||
        /\b(?:at|from|by|inside|including|and)\s+(?:the\s+)?[A-Z][a-z]/.test(predicate) ||
        /\b(?:which|whose|that (?:offers?|serves?|features?|has)|they|their|visitors? to|access to|views? of|guide to)\b/i.test(predicate)) {
        section=undefined; continue;
      }
      const matched=active.filter(([, ,term])=>supports(predicate,term)).map(([fact])=>fact);
      if (!matched.length) continue;
      const text=inherited ? inherited.text+" — "+sentence : sentence;
      hits.push({name,anchor:inherited?"heading":"subject",anchorLine:inherited?.at??null,line,features:matched,sentence,text});
    }
  }
  return hits.sort((a,b)=>b.features.length-a.features.length || a.line-b.line);
}

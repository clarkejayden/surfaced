/**
 * Where to get mentioned: the third-party pages AI's searches already return for a
 * business's customer questions, ranked by how many questions bring each one up.
 *
 * AI assistants answer from the pages their searches return. If the owner's own site
 * isn't among them, a better homepage can't help; a mention on the pages that are can
 * (2b's off-site test on Quad: +56.9 points on held-back questions, ChatGPT lane).
 * This turns the same searches into a list the owner can act on: each page gets a
 * channel (forum thread, Q&A, listing, article, guide) and a plain action. Pages no
 * one outside can post on (official sites, social media, app stores, a rival's own
 * site) are counted but left off the list.
 */
import { cached } from "../cache/cache.js";
import { resolveLink, searchGoogle, type SearchResult, type Where } from "../engines/string.js";
import { urlBelongsTo } from "../scoring/match.js";
import type { Business } from "../shared/types.js";

export type Channel = "forum" | "qa" | "listing" | "article" | "guide";
export type SkipReason = "own_site" | "rival_site" | "official" | "social" | "not_postable" | "unresolved";

export const ACTIONS: Record<Channel, string> = {
  forum: "Reply in this thread, saying who you are",
  qa: "Answer this question, saying who you are",
  listing: "Make sure you're listed here and your details are right",
  article: "Ask the writer to add you, or pitch them a new story",
  guide: "Ask the site to add you to this page",
};

const SOCIAL = new Set(["instagram.com", "facebook.com", "tiktok.com", "x.com", "twitter.com", "linkedin.com", "youtube.com",
  "threads.net", "pinterest.com", "snapchat.com", "lemon8-app.com", "tumblr.com"]);
const NOT_POSTABLE = new Set(["apps.apple.com", "play.google.com", "google.com", "maps.google.com", "colab.research.google.com",
  "docs.google.com", "drive.google.com", "wikipedia.org", "en.wikipedia.org", "amazon.com", "rssing.com"]);
/** Schools' own club platforms count as official; sign-up and form hosts as not postable. */
const OFFICIAL_PLATFORMS = new Set(["campusgroups.com", "campuslabs.com", "presence.io", "collegiatelink.net"]);
const FORMS = new Set(["list-manage.com", "typeform.com", "forms.gle", "jotform.com", "blackbaud.com", "formstack.com",
  "surveymonkey.com", "qualtrics.com", "usestring.ai"]);
const QA = new Set(["quora.com", "answers.com", "ask.metafilter.com"]);
const LISTINGS = new Set(["yelp.com", "tripadvisor.com", "opentable.com", "resy.com", "exploretock.com", "sevenrooms.com",
  "foursquare.com", "eventbrite.com", "meetup.com", "classpass.com", "groupon.com", "bbb.org", "nextdoor.com",
  "doordash.com", "ubereats.com", "grubhub.com", "seamless.com", "thumbtack.com", "angi.com", "zocdoc.com",
  "postmates.com", "menupages.com", "zomato.com", "thefork.com", "happycow.net", "tableagent.com", "autoreserve.com"]);

const STUDENT_RUN = /(^|\.)(studentgroups|studentcouncil|studentgovernment|studentgov)\./;

const host = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");
const under = (h: string, set: Set<string>) => [...set].some((d) => h === d || h.endsWith(`.${d}`));
/** The same brand on any country domain: yelp.ca, eventbrite.co.uk, threads.com. */
const brand = (h: string, set: Set<string>) =>
  under(h, set) || [...set].some((d) => new RegExp(`(^|\\.)${d.split(".")[0]!.replace(/[^a-z0-9-]/g, "")}\\.[a-z]{2,3}(\\.[a-z]{2})?$`).test(h));

/** Name words that say what kind of place it is, not which one: "Wild" is wildrestaurantnyc.com. */
const VENUE_WORDS = ["restaurants?", "bar", "bistro", "cafe", "grill", "kitchen", "pizza", "pizzeria", "tavern", "diner", "bakery",
  "eatery", "lounge", "brasserie", "steakhouse"];
/** Endings a business adds to its own domain: estellesnyc.com, sirrahny.com. */
const DOMAIN_ENDINGS = ["nyc", "ny", "newyork", "hq", "online", "official", ...VENUE_WORDS];
/** A word and what's left after taking endings off it one by one: wildrestaurantnyc, wildrestaurant, wild. */
const trims = (s: string, words: string[]) => {
  const re = new RegExp(`(${words.join("|")})$`);
  const out = [s];
  for (let next = s.replace(re, ""); next !== s && next.length >= 4; next = s.replace(re, "")) out.push((s = next));
  return out;
};
const compact = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

/** The name a host registers, without public suffix: "sweetgreen" for order.sweetgreen.co.uk. */
export function siteLabel(h: string): string {
  const parts = h.split(".");
  const sld = parts.length >= 3 && /^(co|com|org|net|ac|gov|edu)$/.test(parts[parts.length - 2]!) && parts[parts.length - 1]!.length === 2;
  return parts[parts.length - (sld ? 3 : 2)] ?? h;
}

/**
 * Whether a site is a business's own, by its name, for a business with no known
 * domain: the site's name, less endings like "nyc" or "restaurant", is the business's
 * name ("SIMÒ PIZZA - MEATPACKING" is simopizza.com, "Wild" is wildrestaurantnyc.com).
 * Names under four letters are too likely to collide to match this way.
 */
export function siteNamedFor(url: string, business: Business): boolean {
  let h: string;
  try {
    h = host(url);
  } catch {
    return false;
  }
  const [label, ...trimmed] = trims(siteLabel(h).replace(/-/g, ""), DOMAIN_ENDINGS);
  // "SIMÒ PIZZA - MEATPACKING" is simopizza; "The Tippler" is thetippler or tippler.
  const bases = [business.name, ...business.aliases].map((n) => n.split(/\s+(?:-|–|—|\||at)\s+/i)[0]!)
    .flatMap((n) => [compact(n), compact(n.replace(/^the\s+/i, ""))]);
  return [...new Set(bases)].some((base) => {
    if (base.length < 4) return false;
    if (label === base || trimmed.includes(base)) return true;
    // A shortened name only counts on a domain that visibly adds an ending (foursomenyc.com
    // for "Foursome Restaurant and Bar"), so corner.inc isn't taken for "Corner Bistro".
    const short = trims(base, [...VENUE_WORDS, "and", "newyork", "nyc"]).slice(1);
    return trimmed.some((l) => short.includes(l));
  });
}

const belongs = (url: string, b: Business) => (b.domains.length ? urlBelongsTo(url, b) : siteNamedFor(url, b));

/** One URL per page: no fragment, tracking parameters or trailing slash; host without www. */
export function canonicalUrl(input: string | undefined): string | undefined {
  if (!input) return undefined;
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return undefined;
  }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return undefined;
  u.hash = "";
  u.protocol = "https:";
  u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ref$|ref_src$|srsltid$)/.test(k)) u.searchParams.delete(k);
  const s = u.toString();
  return u.pathname !== "/" && s.endsWith("/") && !u.search ? s.slice(0, -1) : s;
}

/** Which channel a page is, or why it's left off the list. */
export function classifyPage(url: string, target: Business, rivals: Business[] = []): { channel: Channel } | { skip: SkipReason } {
  if (belongs(url, target)) return { skip: "own_site" };
  if (rivals.some((r) => belongs(url, r))) return { skip: "rival_site" };
  const h = host(url);
  const path = new URL(url).pathname.toLowerCase();
  // Student-run pages on a school's site (council resource pages, student groups' own sites)
  // list services when asked; the school's own offices stay official.
  if (/\.edu$/.test(h) && STUDENT_RUN.test(h)) return { channel: "guide" };
  if (/\.(edu|gov|mil)$/.test(h) || /\.gov\.[a-z]{2}$/.test(h) || /\.ac\.[a-z]{2}$/.test(h)) return { skip: "official" };
  if (under(h, OFFICIAL_PLATFORMS)) return { skip: "official" };
  if (brand(h, SOCIAL)) return { skip: "social" };
  if (under(h, FORMS)) return { skip: "not_postable" };
  if (under(h, NOT_POSTABLE)) return { skip: "not_postable" };
  if (under(h, new Set(["reddit.com"]))) return /\/comments\//.test(path) ? { channel: "forum" } : { skip: "not_postable" };
  if (brand(h, new Set(["tripadvisor.com"])) && /showtopic/.test(path)) return { channel: "forum" };
  if (/(^|\.)forums?\./.test(h) || /\/(forums?|threads?|topics?|discussions?|community)\//.test(path)) return { channel: "forum" };
  // A Discourse thread: /t/<slug>/<id>.
  if (/^\/t\/[^/]+\/\d+/.test(path)) return { channel: "forum" };
  if (under(h, QA) || h.endsWith("stackexchange.com")) return { channel: "qa" };
  // A listing site's blog (blog.resy.com) is writing, not a listing.
  if (brand(h, LISTINGS) && !/^blog\./.test(h)) return { channel: "listing" };
  if (/\/(19|20)\d\d\/\d{1,2}\//.test(path) || /\/(news|story|stories)\//.test(path)) return { channel: "article" };
  return { channel: "guide" };
}

export interface QuestionSearch {
  question: string;
  results: SearchResult[];
}

export interface MentionPage {
  url: string;
  host: string;
  title: string;
  snippet: string;
  channel: Channel;
  action: string;
  /** Questions whose search returned this page within the depth, best first. */
  questions: string[];
  /** Questions where it ranked in the top three, the pages AI is likeliest to read in full. */
  top3: number;
  best_rank: number;
}

export interface MentionTargets {
  searches: number;
  /** Searches that returned the business's own site within the depth. */
  own_site_searches: number;
  pages: MentionPage[];
  skipped: Record<SkipReason, number>;
}

/**
 * Rank the postable third-party pages across a set of question searches. A page counts
 * once per question, at its best rank within `depth` (default 8, the organic results AI
 * search tools usually read from); ties break on top-three hits, then best rank.
 */
export function rankMentionTargets(searches: QuestionSearch[], target: Business, rivals: Business[] = [], depth = 8): MentionTargets {
  const pages = new Map<string, MentionPage & { ranks: Map<string, number> }>();
  const skipped: Record<SkipReason, number> = { own_site: 0, rival_site: 0, official: 0, social: 0, not_postable: 0, unresolved: 0 };
  const skippedUrls = new Set<string>();
  let own = 0;
  for (const { question, results } of searches) {
    let ownHere = false;
    for (const r of results) {
      if (!(r.position >= 1 && r.position <= depth)) continue;
      const url = canonicalUrl(r.url);
      // An unresolved search redirect isn't a page anyone can act on.
      if (!url || UNRESOLVED.test(url)) {
        skipped.unresolved++;
        continue;
      }
      const kind = classifyPage(url, target, rivals);
      if ("skip" in kind) {
        if (kind.skip === "own_site") ownHere = true;
        if (!skippedUrls.has(url)) (skipped[kind.skip]++, skippedUrls.add(url));
        continue;
      }
      let page = pages.get(url);
      if (!page) {
        page = {
          url, host: host(url), title: r.title?.trim() ?? "", snippet: r.snippet?.trim() ?? "",
          channel: kind.channel, action: ACTIONS[kind.channel], questions: [], top3: 0, best_rank: r.position, ranks: new Map(),
        };
        pages.set(url, page);
      }
      const prev = page.ranks.get(question);
      if (prev === undefined || r.position < prev) page.ranks.set(question, r.position);
      if (r.position < page.best_rank) (page.best_rank = r.position, page.title = r.title?.trim() || page.title, page.snippet = r.snippet?.trim() || page.snippet);
    }
    if (ownHere) own++;
  }
  const list = [...pages.values()].map(({ ranks, ...p }) => {
    const ordered = [...ranks.entries()].sort((a, b) => a[1] - b[1]);
    return { ...p, questions: ordered.map(([q]) => q), top3: ordered.filter(([, r]) => r <= 3).length };
  });
  list.sort((a, b) => b.questions.length - a.questions.length || b.top3 - a.top3 || a.best_rank - b.best_rank || a.url.localeCompare(b.url));
  return { searches: searches.length, own_site_searches: own, pages: list, skipped };
}

const UNRESOLVED = /^https:\/\/request\.usestring\.ai\/v1\/search\/link\//;

/**
 * Retry String redirect links the search left unresolved, a few at a time: they
 * resolve one by one, but a burst of lookups can time out.
 */
export async function resolveLeftovers(results: SearchResult[], resolve = resolveLink, concurrency = 3, attempts = 3): Promise<SearchResult[]> {
  const out = results.map((r) => ({ ...r }));
  const todo = out.filter((r) => r.url && UNRESOLVED.test(r.url));
  const worker = async () => {
    for (let r = todo.shift(); r; r = todo.shift()) {
      for (let i = 0; i < attempts && r.url && UNRESOLVED.test(r.url); i++) r.url = (await resolve(r.url)) ?? r.url;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}

/**
 * Run each question as an ordinary Google search at `where` (cached, a few at a time),
 * then rank. A failed search is left out and counted in `failed`.
 */
export async function findMentionTargets(
  questions: string[], where: Where, target: Business, rivals: Business[] = [],
  opts: { depth?: number; concurrency?: number; search?: typeof searchGoogle; resolve?: typeof resolveLink; cache?: boolean } = {},
): Promise<MentionTargets & { failed: number }> {
  const search = opts.search ?? searchGoogle;
  const done: QuestionSearch[] = [];
  let failed = 0;
  const queue = [...new Set(questions.map((q) => q.trim()).filter(Boolean))];
  const worker = async () => {
    for (let q = queue.shift(); q !== undefined; q = queue.shift()) {
      try {
        const run = () => search(q!, where);
        const raw = opts.cache === false ? await run() : await cached("raw/mention-search", { q, where }, run);
        done.push({ question: q, results: await resolveLeftovers(raw.results, opts.resolve) });
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 4) }, worker));
  const order = new Map(questions.map((q, i) => [q.trim(), i]));
  done.sort((a, b) => order.get(a.question)! - order.get(b.question)!);
  return { ...rankMentionTargets(done, target, rivals, opts.depth), failed };
}

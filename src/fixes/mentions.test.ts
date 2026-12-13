import assert from "node:assert/strict";
import { test } from "node:test";
import type { Business } from "../shared/types.js";
import { canonicalUrl, classifyPage, findMentionTargets, rankMentionTargets, resolveLeftovers, siteLabel, siteNamedFor } from "./mentions.js";

const target: Business = { id: "quad", name: "Quad", aliases: [], domains: ["joinquad.ai"] } as Business;
const rival: Business = { id: "wat2do", name: "Wat2Do", aliases: [], domains: ["wat2do.io"] } as Business;
const kind = (url: string) => {
  const k = classifyPage(url, target, [rival]);
  return "skip" in k ? `skip:${k.skip}` : k.channel;
};

test("pages get a channel, or a reason they're left off", () => {
  assert.equal(kind("https://joinquad.ai/about"), "skip:own_site");
  assert.equal(kind("https://columbia.wat2do.io/"), "skip:rival_site");
  assert.equal(kind("https://lionhub.columbia.edu/organizations"), "skip:official");
  assert.equal(kind("https://www.nyc.gov/events"), "skip:official");
  assert.equal(kind("https://www.instagram.com/p/abc/"), "skip:social");
  assert.equal(kind("https://sipa.campusgroups.com/mwg/club_signup"), "skip:official");
  assert.equal(kind("https://columbia.us15.list-manage.com/subscribe?u=1"), "skip:not_postable");
  assert.equal(kind("https://apps.apple.com/us/app/x/id1"), "skip:not_postable");
  assert.equal(kind("https://www.reddit.com/r/columbia/"), "skip:not_postable");
  assert.equal(kind("https://www.reddit.com/r/columbia/comments/abc/clubs/"), "forum");
  assert.equal(kind("https://www.tripadvisor.com/ShowTopic-g60763-i5-k1.html"), "forum");
  assert.equal(kind("https://forum.example.com/t/clubs"), "forum");
  assert.equal(kind("https://www.quora.com/What-are-clubs-at-Columbia"), "qa");
  assert.equal(kind("https://www.yelp.com/search?find_desc=pizza"), "listing");
  assert.equal(kind("https://www.eventbrite.ca/d/ny--new-york/columbia-university/"), "listing");
  assert.equal(kind("https://www.eventbrite.co.uk/e/1"), "listing");
  assert.equal(kind("https://www.threads.com/@columbia/post/1"), "skip:social");
  assert.equal(kind("https://notyelp.com/x"), "guide");
  assert.equal(kind("https://www.tripadvisor.com/Attractions-g60763.html"), "listing");
  assert.equal(kind("https://www.columbiaspectator.com/spectrum/2024/09/25/guide/"), "article");
  assert.equal(kind("https://www.meetyourclass.com/columbia/clubs-and-orgs"), "guide");
});

test("a restaurant's pages: review sites are listings, its own and rivals' sites are skipped", () => {
  const b = (id: string, name: string, domains: string[] = []) => ({ id, name, aliases: [], domains }) as Business;
  const pastis = b("pastis", "Pastis", ["pastisnyc.com"]);
  const rivals = [b("catch", "Catch", ["catchrestaurants.com"]), b("sweetgreen", "sweetgreen"), b("wild", "Wild"),
    b("corner_bistro", "Corner Bistro"), b("simo", "SIMÒ PIZZA - MEATPACKING"), b("foursome", "Foursome Restaurant and Bar")];
  const k = (url: string) => {
    const r = classifyPage(url, pastis, rivals);
    return "skip" in r ? `skip:${r.skip}` : r.channel;
  };
  assert.equal(k("https://pastisnyc.com/?utm_source=GoogleBusinessProfile"), "skip:own_site");
  assert.equal(k("https://catchrestaurants.com/location/catch-nyc"), "skip:rival_site");
  // Rivals with no known domain, by name.
  assert.equal(k("https://sweetgreen.com/locations/meatpacking"), "skip:rival_site");
  assert.equal(k("https://www.wildrestaurantnyc.com/"), "skip:rival_site");
  assert.equal(k("https://simopizza.com/menu"), "skip:rival_site");
  assert.equal(k("https://foursomenyc.com/"), "skip:rival_site");
  // A guide site that only shares a word with a rival's name stays on the list.
  assert.equal(k("https://corner.inc/guides/new-york-city/late-night-food"), "guide");
  // Review and booking sites, on any country domain.
  assert.equal(k("https://www.yelp.com/biz/pastis-new-york-3"), "listing");
  assert.equal(k("https://m.yelp.com/search?find_desc=brunch"), "listing");
  assert.equal(k("https://www.opentable.com/r/pastis-new-york"), "listing");
  assert.equal(k("https://www.tripadvisor.com/Restaurant_Review-g60763-d1-Pastis.html"), "listing");
  assert.equal(k("https://www.tripadvisor.com.sg/Restaurants-g60763-zfn7102359-New_York_City.html"), "listing");
  assert.equal(k("https://resy.com/cities/new-york-ny/venues/pastis"), "listing");
  assert.equal(k("https://tableagent.com/new-york-city/occasion/quiet-conversation"), "listing");
  // A listing site's blog is writing; a review site's forum is a forum, on any country domain.
  assert.equal(k("https://blog.resy.com/the-one-who-keeps-the-book/toughest-restaurant-reservations-nyc"), "guide");
  assert.equal(k("https://www.tripadvisor.co.uk/ShowTopic-g60763-i5-k2413149-Vegan.html"), "forum");
  // Q&A and forum boards beyond the big ones.
  assert.equal(k("https://thevendry.com/discussions/vQNpVLzM/which-nyc-restaurants-are-best-for-large-dinners"), "forum");
  assert.equal(k("https://hungryonion.org/t/quiet-and-excellent-midtown-dining/34365"), "forum");
  assert.equal(k("https://ask.metafilter.com/281737/Vegetarian-friendly-dinner-in-Manhattan-for-20"), "qa");
  // Lemon8 and Tumblr are social media; feed mirrors aren't anyone's page.
  assert.equal(k("https://www.lemon8-app.com/discover/cheap%20food%20spots%20in%20nyc?region=us"), "skip:social");
  assert.equal(k("https://someone.tumblr.com/post/1/best-bars"), "skip:social");
  assert.equal(k("https://simply5717.rssing.com/chan-1/article145.html"), "skip:not_postable");
  assert.equal(k("https://www.theinfatuation.com/new-york/guides/meatpacking-district-restaurants"), "guide");
});

test("a site's registered name, and matching it to a business with no domain", () => {
  assert.equal(siteLabel("order.sweetgreen.co.uk"), "sweetgreen");
  assert.equal(siteLabel("estellesnyc.com"), "estellesnyc");
  const b = (name: string, aliases: string[] = []) => ({ id: "x", name, aliases, domains: [] }) as Business;
  assert.equal(siteNamedFor("https://estellesnyc.com/", b("Estelle's")), true);
  assert.equal(siteNamedFor("https://www.the-tippler.com/", b("The Tippler")), true);
  assert.equal(siteNamedFor("https://mediterrania.com/", b("Mēdüzā Mediterrania New York", ["Mēdüzā Mediterrania"])), false);
  assert.equal(siteNamedFor("https://meduzamediterrania.com/", b("Mēdüzā Mediterrania New York", ["Mēdüzā Mediterrania"])), true);
  // Too short to match by name.
  assert.equal(siteNamedFor("https://ace.com/", b("ACE")), false);
  assert.equal(siteNamedFor("not a url", b("Pastis")), false);
});

test("canonical URLs drop tracking, fragments, www and trailing slashes", () => {
  assert.equal(canonicalUrl("http://www.Example.com/a/?utm_source=x&id=2#top"), "https://example.com/a/?id=2");
  assert.equal(canonicalUrl("https://www.example.com/a/"), "https://example.com/a");
  assert.equal(canonicalUrl("https://example.com/"), "https://example.com/");
  assert.equal(canonicalUrl("ftp://example.com/x"), undefined);
  assert.equal(canonicalUrl("not a url"), undefined);
});

test("pages rank by questions covered, then top-three hits, then best rank", () => {
  const r = (position: number, url: string, title = url) => ({ position, url, title, snippet: "" });
  const out = rankMentionTargets([
    { question: "q1", results: [r(1, "https://joinquad.ai/"), r(2, "https://www.quora.com/A"), r(5, "https://guide.com/x")] },
    { question: "q2", results: [r(4, "https://www.quora.com/A/"), r(2, "https://guide.com/x"), r(9, "https://deep.com/")] },
    { question: "q3", results: [r(1, "https://lionhub.columbia.edu/"), r(3, "https://www.reddit.com/r/columbia/comments/1/clubs/")] },
    { question: "q3", results: [r(6, "https://www.quora.com/A"), r(2, "https://request.usestring.ai/v1/search/link/v1.abc")] },
  ], target, [rival]);
  assert.equal(out.searches, 4);
  assert.equal(out.own_site_searches, 1);
  assert.deepEqual(out.pages.map((p) => [p.url, p.questions, p.top3]), [
    ["https://quora.com/A", ["q1", "q2", "q3"], 1],
    ["https://guide.com/x", ["q2", "q1"], 1],
    ["https://reddit.com/r/columbia/comments/1/clubs", ["q3"], 1],
  ]);
  assert.equal(out.skipped.official, 1);
  assert.equal(out.skipped.own_site, 1);
  assert.equal(out.skipped.unresolved, 1);
  assert.match(out.pages[0]!.action, /Answer this question/);
});

test("searches run once per distinct question; failures are counted, not fatal", async () => {
  const calls: string[] = [];
  const out = await findMentionTargets(["clubs at columbia", "boom", " clubs at columbia "], { location: "x" }, target, [], {
    cache: false,
    search: async (q) => {
      calls.push(q);
      if (q.startsWith("boom")) throw new Error("down");
      return { results: [{ position: 1, url: "https://www.quora.com/A", title: "A", snippet: "" }], places: [] };
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(out.failed, 1);
  assert.equal(out.pages.length, 1);
});

test("unresolved String links get retried; ones that stay unresolved are kept as they are", async () => {
  const link = (n: number) => `https://request.usestring.ai/v1/search/link/v1.${n}`;
  let tries = 0;
  const out = await resolveLeftovers(
    [{ position: 1, url: link(1), title: "", snippet: "" }, { position: 2, url: link(2), title: "", snippet: "" },
      { position: 3, url: "https://quora.com/A", title: "", snippet: "" }],
    async (u) => (u === link(1) && ++tries >= 2 ? "https://reddit.com/r/x/comments/1/y" : u),
  );
  assert.deepEqual(out.map((r) => r.url), ["https://reddit.com/r/x/comments/1/y", link(2), "https://quora.com/A"]);
});

test("student-run pages on a school's site are guides; the school's own offices stay official", () => {
  const q: Business = { id: "q", name: "Quad", aliases: [], domains: ["joinquad.ai"] };
  const kind = (u: string) => { const k = classifyPage(u, q); return "skip" in k ? `skip:${k.skip}` : k.channel; };
  assert.equal(kind("https://studentcouncil.college.columbia.edu/content/student-group-resources"), "guide");
  assert.equal(kind("https://abc.studentgroups.columbia.edu/content/current-groups"), "guide");
  assert.equal(kind("https://studentgroups.columbia.edu/"), "guide");
  assert.equal(kind("https://universitylife.columbia.edu/content/get-involved"), "skip:official");
  assert.equal(kind("https://lionhub.columbia.edu/club_signup"), "skip:official");
  assert.equal(kind("https://studentgroups.example.com/"), "guide");
});

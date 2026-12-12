import assert from "node:assert/strict";
import test from "node:test";
import { mkdir } from "node:fs/promises";
import type { SnapshotSet } from "../../../src/shared/types.js";
import { eligiblePage, extend, extract, normalize, urlKey, type Page, type Venue } from "./extract.js";
import { raw } from "./common.js";
import { dry, simulation, verifyWire } from "./requests.js";

const time = "2026-12-12T01:00:00.000Z";
const venues = ["Café Juniper", "Hotel Juniper", "Juniper", "Rose Kitchen", "Ash Grill", "Elm House"].map(name=>({
  name,key:normalize(name),address:"12 Avenue, New York, NY",category:"Restaurant",cardRank:1,
  archive:"fixture",ordinaryKey:"search",captureSha:"unused",capturedAt:time,
})) satisfies Venue[];
const page = (url: string, body: string, intent="drinks", archiveOrder=0): Page =>
  ({url,body,bodySha:"unused",captureSha:"unused",capturedAt:time,
    archive:"fixture",archiveOrder,key:url,origins:[{intent,prompt:"fixture",rank:1}]});
const question = {id:"q",text:"cocktail bar with a fireplace nearby",intent:"drinks",terms:["fireplace","cocktail"]};

test("headings attach adjacent descriptions only, with raw coordinates and whole-venue matching",()=>{
  const input = page("https://journal.example/story",[
    "<!--", "Café Juniper has a fireplace and many excellent cocktails for dinner.", "-->",
    "## 1. [Café Juniper](https://juniper.example/)",
    "There is a working fireplace in the side room near the bar.",
    "Hotel Juniper and Café Juniper share a fireplace and a cocktail menu.",
    "The fireplace is available in the lounge for guests to enjoy.",
    "### Advertising",
    "The fireplace is near the table which opens for cocktail service.",
    "## Rose Kitchen",
    "Book now for cocktails and try the fireplace in the large room.",
    "```markdown",
    "Rose Kitchen has a fireplace in the side room and several new cocktails.",
    "```",
    "> Rose Kitchen has a fireplace in the side room and several new cocktails.",
    "Café Juniper has a seasonal cocktail program for locals at the bar.",
  ].join("\n"));
  const rows = extract(input,venues,question.terms);
  assert.deepEqual(rows.map(p=>[p.venue.name,p.line,p.headingLine]),[
    ["Café Juniper",5,4],["Café Juniper",16,null],
  ]);
  assert.equal(rows[0]?.text,"1. Café Juniper — There is a working fireplace in the side room near the bar.");
  assert.equal(rows[0]?.rawHeading,"## 1. [Café Juniper](https://juniper.example/)");
  assert.equal(rows[0]?.venue.address,"12 Avenue, New York, NY");
  assert(eligiblePage(input.url,input.body));
  assert(!eligiblePage("https://www.yelp.com/biz/test",input.body));
  assert(!eligiblePage(input.url,"## Just a moment…"));
  assert(!eligiblePage("http://127.0.0.1/",input.body));
});

test("same-intent wins compatible ties and one real passage can extend an existing URL in-place",async ()=>{
  process.env.ANTHROPIC_API_KEY = "offline-test";
  await mkdir(raw,{recursive:true,mode:0o700});
  const url = "https://journal.example/story/?utm_campaign=old";
  const base: SnapshotSet = {id:"fixture",context:{q:["s1","s2","s3"]},snapshots:{
    s1:{id:"s1",url,markdown:"Search result snippet\nA restaurant roundup",kind:"other",fetched_at:time},
    s2:{id:"s2",url:"https://guide.example/",markdown:"A different article",kind:"other",fetched_at:time},
    s3:{id:"s3",url:"https://news.example/duplicate",markdown:"Elm House has a fireplace and a cocktail option in the side room.",kind:"other",fetched_at:time},
  }};
  const picked = page("https://www.journal.example/story",
    "There is a cocktail menu at Rose Kitchen with excellent seasonal ingredients.");
  const other = page("https://journal.example/story",
    "There is a cocktail menu at Ash Grill with excellent seasonal ingredients.","quick_lunch");
  const duplicate = page("https://news.example/duplicate/",base.snapshots.s3!.markdown);
  const passages = [other,picked,duplicate].flatMap(doc=>extract(doc,venues,question.terms));
  const {treatment,appended,decisions} = extend(base,[question],passages);
  assert.equal(urlKey(url),urlKey(picked.url));
  assert.deepEqual(decisions[0]?.selected.map(item=>item.passage.venue.name),["Rose Kitchen"]);
  assert.equal(appended.length,0);
  assert.equal(treatment.context.q?.length,3);
  assert.equal(treatment.snapshots[treatment.context.q![0]!]!.fetched_at,time);
  for (const key of ["s1","s2","s3"]) assert.deepEqual(treatment.snapshots[key],base.snapshots[key]);
  const baseline = await simulation([question],base,[],dry);
  const candidate = await simulation([question],treatment,appended,dry);
  for (const run of [0,1,2]) verifyWire(baseline.posts.get("q-"+run),candidate.posts.get("q-"+run),[
    {text:picked.body,url:picked.url,extended:true,priorUrl:url},
  ]);
});

test("one publisher and URL per venue, stable under input permutation, with a three-passage cap",()=>{
  const docs = [page("https://a.example/one","Café Juniper has a fireplace with a seasonal cocktail menu near the bar."),
    page("https://a.example/two","Rose Kitchen has a working fireplace in its room with a cocktail menu."),
    page("https://b.example/one","Café Juniper has a fireplace and a cocktail program for local diners."),
    page("https://c.example/one","Ash Grill has a fireplace in the main lounge near the bar."),
    page("https://d.example/one","Elm House has a cocktail menu with classics near its dining room."),
    page("https://e.example/one","Hotel Juniper has a fireplace with several tables for visitors.")];
  const passages = docs.flatMap(doc=>extract(doc,venues,question.terms));
  const baseline: SnapshotSet = {id:"fixture",context:{q:[]},snapshots:{}};
  const selection = extend(baseline,[question],passages);
  assert.deepEqual(selection,extend(baseline,[question],[...passages].reverse()));
  assert.deepEqual(selection.decisions[0]?.selected.map(item=>item.passage.venue.name),
    ["Café Juniper","Ash Grill","Elm House"]);
  assert.equal(selection.appended.length,3);
});

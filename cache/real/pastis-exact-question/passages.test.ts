import test from "node:test";
import assert from "node:assert/strict";
import type { Snapshot } from "../../../src/shared/types.js";
import { extract, plan, urlIdentity, type Card, type Destination } from "./passages.js";
import { build } from "./treatment.js";
import { resolveBytes, type Bytes } from "./archive.js";

const guide:Destination={channel:"organic",title:"Local dining guide",url:"https://guide.example/places",rank:2};
const card:Card={rank:1,name:"Cedar Table",address:"72 West 14th Street, New York, NY",url:"https://cedartable.example/"};
const other={...card,rank:2,name:"Green Pearl",url:"https://greenpearl.example/"};
const q="Which bars offer mocktails in Meatpacking?";
const read=(body:string)=>extract(q,guide,[card,other],body);
test("venue subjects and linked headings attribute only a concrete question feature",()=>{
  assert.deepEqual(read("Cedar Table serves seasonal mocktails.")[0]?.features,["mocktails"]);
  const hits=extract(q,guide,[],"## [Cedar Table](https://cedartable.example/)\n\nOur bar serves seasonal mocktails.");
  assert.equal(hits[0]?.text,"Cedar Table — Our bar serves seasonal mocktails.");
  assert.deepEqual([hits[0]?.anchorLine,hits[0]?.line],[1,3]);
  assert.equal(extract("Can we get a mezcal flight?",guide,[card],"Cedar Table serves mezcal.").length,0);
  assert.equal(extract("Can we get a mezcal flight?",guide,[card],"Cedar Table serves a mezcal flight.")[0]?.name,card.name);
});
test("no transfer across headings, formatting, other subjects or other venues",()=>{
  for (const boundary of ["### Elsewhere","**New Place**","[Another Room](https://another.example/)","| Place | Drinks |",
    "> Green Pearl is over the road.","- The Next Place","---","Subscribe","A neighboring restaurant opened last week.",
    "Green Pearl serves lunch.","```js\nignored\n```"]) {
    assert.equal(read("## Cedar Table\n"+boundary+"\nOur bar serves seasonal mocktails.").length,0,boundary);
  }
  assert.equal(read("## Cedar Table\n### Green Pearl\nOur bar serves seasonal mocktails.")[0]?.name,other.name);
  assert.equal(read("## Cedar Table\n"+"\n".repeat(7)+"Our bar serves seasonal mocktails.").length,0);
  assert.equal(read("<!--\n## Cedar Table\n-->\nOur bar serves seasonal mocktails.").length,0);
});
test("negation, wrong venue, quotations, navigation, truncated and indirect claims abstain",()=>{
  for (const line of ["The author mentions Cedar Table and mocktails.","Cedar Tables serves mocktails.",
    "Cedar Table does not serve mocktails.","Cedar Table offers no mocktails.","Cedar Table offers directions to a place serving mocktails.",
    "Cedar Table offers a guide to seasonal mocktails.","Cedar Table serves drinks while Green Pearl serves mocktails.",
    "Cedar Table serves mocktails at Green Pearl.","Cedar Table serves mocktails on the menu next door.",
    "Cedar Table serves seasonal mocktails…","Cedar Table serves mocktails?","Cedar Table serves cocktails, not mocktails.",
    "## [Our Menu](https://totallydifferent.example/)\nOur bar serves seasonal mocktails.",
    "## Unknown Venue\nOur bar serves seasonal mocktails.","[Cedar Table serves mocktails.](https://other.example/)"]) {
    assert.equal(read(line).length,0,line);
  }
});
test("card websites require matching branch address and venue",()=>{
  const site:Destination={channel:"card",title:card.name,url:card.url!,rank:1,card};
  const body="Cedar Table serves seasonal mocktails.";
  assert.equal(extract(q,site,[card],body).length,0);
  assert.equal(extract(q,site,[card],body+"\n72 W 14th St, New York, NY")[0]?.name,card.name);
  assert.equal(extract(q,site,[card,other],"Green Pearl serves seasonal mocktails.\n72 W 14th St, New York, NY").length,0);
});
test("three destinations decided without cache availability, no refill, no branch alias",()=>{
  const rows=[{rank:1,url:"https://yelp.com/x"},guide,{rank:3,url:card.url!},{rank:4,url:"https://another.example/"},
    {rank:9,url:"https://ninth.example/"}];
  assert.deepEqual(plan(rows,[other,card],new Set([1,2])).map(x=>[x.channel,x.rank]),[["organic",2],["card",1],["organic",4]]);
  assert.notEqual(urlIdentity(card.url+"?branch=east"),urlIdentity(card.url+"?branch=west"));
  const page:Bytes={collection:"official",at:"2026-01-01T00:00:00Z",url:card.url!,capture:"test",hash:null,body:"test",status:"ok"};
  assert.equal(resolveBytes([page],card.url+"?utm_medium=search","new","2026-01-02T00:00:00Z"),page);
  assert.equal(resolveBytes([page],card.url!,"new","2025-12-31T00:00:00Z"),undefined);
});
test("selection creates simulator snapshots under original source and page budgets",()=>{
  const src:Snapshot={id:"one",kind:"publisher",url:guide.url,fetched_at:"t",markdown:"result\n\nFetched page text\n"+"z".repeat(100),
    retrieval:{channel:"organic",rank:2,snippet:"result",page:{markdown:"z".repeat(100)}}};
  const local:Snapshot={id:"two",kind:"other",url:"https://maps.example/venue",fetched_at:"t",markdown:"Local place snippet\nCedar Table",retrieval:{channel:"local_pack",rank:1}};
  const body="## Cedar Table\nOur bar serves seasonal mocktails.";
  const page:Bytes={collection:"test",at:"t",url:guide.url,status:"ok",body,capture:"test",hash:null};
  const a=build(q,[src,local],[{...guide,snippet:"Cedar Table serves seasonal mocktails."}],[card],[2],url=>url===guide.url?page:undefined);
  assert.equal(a.output.length,2); assert(a.used<=a.budget);
  assert.equal(a.output[0]?.markdown,"result\n\nFetched page text\nCedar Table — Our bar serves seasonal mocktails.");
  assert.equal(a.output[1],local); assert.equal(a.snippets.length,1); assert.equal(a.decisions[1]?.status,"missing-bytes");
  assert.equal(src.retrieval?.channel==="organic" && src.retrieval.page?.markdown,"z".repeat(100));
});
test("grounded menu entries and affirmative amenity fields work without a sentence",()=>{
  const site:Destination={channel:"card",title:card.name,url:card.url!,rank:1,card};
  const body="# Cedar Table\n72 West 14th Street, New York, NY\n## Drinks\n- Espresso Martini — $18";
  const menu=extract("Where can I get a martini?",site,[card],body);
  assert.equal(menu[0]?.anchor,"official menu");
  assert.equal(extract("Where can I get a martini?",site,[card],body.replace("## Drinks","## Nearby bars")).length,0);
  assert.equal(extract("Where can I get a martini?",site,[card],body+"\n99 East 12th Street").length,0);
  assert.equal(extract("Where has a patio?",guide,[card],"## Cedar Table\n**Outdoor seating:** Patio")[0]?.anchor,"section field");
  assert.equal(extract("Where has a patio?",guide,[card],"## Cedar Table\n**Outdoor seating:** No patio").length,0);
});
test("nonvisible bodies, negative suffixes, merchandise and other cities cannot establish availability",()=>{
  for (const input of ["<script>\nCedar Table serves seasonal mocktails.\n</script>",
    "<template>\n## Cedar Table\nOur bar serves seasonal mocktails.\n</template>",
    "---\nCedar Table serves seasonal mocktails.\n---", "Cedar Table is mocktail-free.",
    "Cedar Table offers mocktail classes."]) assert.equal(read(input).length,0,input);
  const site:Destination={channel:"card",title:card.name,url:card.url!,rank:1,card};
  assert.equal(extract(q,site,[card],"Cedar Table serves mocktails.\n72 West 14th Street, Austin, TX").length,0);
});
test("an official passage needs a matching business host and a visible local address",()=>{
  const site:Destination={channel:"card",title:card.name,url:card.url!,rank:1,card};
  const claim="Cedar Table serves mocktails.";
  const street="72 West 14th Street, New York, NY";
  assert.equal(extract(q,{...site,url:"https://directory.example/listing"},[card],claim+"\n"+street).length,0);
  assert.equal(extract(q,site,[card],claim+"\n```\n"+street+"\n```").length,0);
  assert.equal(extract(q,site,[card],claim+"\n"+street+"\n72 West 14th Street, Austin, TX").length,0);
  assert.equal(read("    Cedar Table serves mocktails.").length,0);
});

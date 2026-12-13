import assert from "node:assert/strict";
import { test } from "node:test";
import type { MentionPage } from "../fixes/mentions.js";
import type { AnswerRecord, Business } from "../shared/types.js";
import { coverage, gaps, regularRivals, visibleText, writtenAsName } from "./rival-coverage.js";

const rec = (named: string[], status = "ok") => ({ businesses_mentioned_in_order: named, status }) as unknown as AnswerRecord;
const biz = (id: string, name: string) => ({ id, name, aliases: [], domains: [] }) as Business;
const roster = [biz("acme", "Acme Events"), biz("lionhub", "LionHub"), biz("wat2do", "Wat2Do"), biz("rare", "Rare Club")];
const page = (url: string, questions: number): MentionPage =>
  ({ url, host: "", title: "", snippet: "", channel: "guide", action: "", questions: Array(questions).fill("q"), top3: 0, best_rank: 1 });

test("regular rivals: named in at least 5% of scored answers, target and errors left out", () => {
  const records = [
    ...Array.from({ length: 18 }, () => rec(["lionhub"])),
    rec(["wat2do", "wat2do"]), rec(["acme", "rare"]),
    rec(["wat2do"], "error"), rec(["wat2do"], "error"),
  ];
  assert.deepEqual(regularRivals(records, "acme"), [{ id: "lionhub", answers: 18 }, { id: "wat2do", answers: 1 }, { id: "rare", answers: 1 }]);
  assert.deepEqual(regularRivals(records, "acme", 0.1).map((r) => r.id), ["lionhub"]);
});

test("gaps: read pages naming regular rivals but not the target, most questions first", () => {
  const regulars = new Set(["lionhub", "wat2do"]);
  const pages = [
    coverage(page("https://a.com", 1), "Try LionHub and Wat2Do.", roster, "acme", regulars),
    coverage(page("https://b.com", 3), "LionHub lists clubs.", roster, "acme", regulars),
    coverage(page("https://c.com", 5), "Acme Events and LionHub.", roster, "acme", regulars),
    coverage(page("https://d.com", 9), undefined, roster, "acme", regulars),
    coverage(page("https://e.com", 7), "Rare Club only.", roster, "acme", regulars),
  ];
  assert.deepEqual(pages[0]!.rivals, ["lionhub", "wat2do"]);
  assert.equal(pages[2]!.names_target, true);
  assert.equal(pages[3]!.read, false);
  assert.deepEqual(gaps(pages).map((p) => p.url), ["https://b.com", "https://a.com"]);
});

test("link targets and bare URLs aren't mentions", () => {
  assert.equal(visibleText("See [the guide](https://lionhub.example/x) or https://wat2do.io/clubs now."), "See [the guide] or   now.");
  const p = coverage(page("https://f.com", 1), "Logo: ![x](https://cdn.example/wat2do%20logo.svg). Ask LionHub.", roster, "acme", new Set(["lionhub", "wat2do"]));
  assert.deepEqual(p.rivals, ["lionhub"]);
});

test("prose words aren't names: a match must be written as a name", () => {
  const b = (name: string) => ({ id: "x", name, aliases: [], domains: [] }) as Business;
  assert.equal(writtenAsName("Plenty on the menu to catch your attention.", b("Catch")), false);
  assert.equal(writtenAsName("3. Catch — seafood, three floors.", b("Catch")), true);
  assert.equal(writtenAsName("It resides in the living room of our dreams.", b("The Living Room")), false);
  assert.equal(writtenAsName("Try SIMÒ PIZZA or Simo Pizza nearby.", b("SIMÒ PIZZA")), true);
  assert.equal(writtenAsName("Drinks at Rory's Rooftop Bar.", b("Rory’s Rooftop Bar")), true);
  const quad = { id: "quad", name: "Quad", aliases: [], domains: [], ambiguous: { names: ["Quad"] } } as unknown as Business;
  assert.equal(writtenAsName("anything", quad), true, "an ambiguity rule already decided");
  const p = coverage(page("https://g.com", 1), "Wild nights. Plenty to catch your eye at Rare Club.", [...roster, biz("catch", "Catch"), biz("wild", "Wild")], "acme", new Set(["catch", "wild"]));
  assert.deepEqual(p.rivals, ["wild"]);
});

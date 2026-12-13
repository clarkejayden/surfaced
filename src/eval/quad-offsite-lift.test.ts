import assert from "node:assert/strict";
import { test } from "node:test";
import type { Snapshot, SnapshotSet } from "../shared/types.js";
import { editThirdParty, GROUPS, insertMention } from "./quad-offsite-lift.js";

test("off-site groups sort retrieved pages by who could post there", () => {
  assert.ok(GROUPS.reddit!("https://www.reddit.com/r/columbia/comments/abc/clubs/"));
  assert.ok(!GROUPS.reddit!("https://www.reddit.com/r/columbia/"));
  assert.ok(!GROUPS.reddit!("https://www.reddit.com/r/columbia/comments/q1ha3h/warm_study_spots/"));
  assert.ok(!GROUPS.reddit!("https://www.reddit.com/r/ApplyingToCollege/comments/17eziw5/columbia_application_deadline/"));
  assert.ok(GROUPS.quora!("https://www.quora.com/What-are-clubs-at-Columbia"));
  assert.ok(GROUPS.guide!("https://www.meetyourclass.com/columbia/clubs-and-orgs"));
  for (const u of ["https://lionhub.columbia.edu/x", "https://www.instagram.com/p/1/", "https://www.quadeducationgroup.com/blog/x", "https://apps.apple.com/us/app/1", "https://sipa.campusgroups.com/x",
    "https://columbia.wat2do.io/", "https://joinquad.ai/", "https://www.quora.com/x", "https://www.reddit.com/r/columbia/comments/a/b/"]) {
    assert.ok(!GROUPS.guide!(u), u);
  }
});

test("the mention goes in mid-page and the body stays under the cap", () => {
  const body = "first line\nsecond line\nthird line\nfourth line";
  const out = insertMention(body, "MENTION");
  assert.ok(out.indexOf("MENTION") > out.indexOf("second line"));
  assert.ok(out.indexOf("MENTION") < out.indexOf("third line"));
  assert.ok(insertMention("x\n".repeat(2000), "MENTION").length <= 2500);
});

test("only fetched third-party bodies matching the group are edited, in every context", () => {
  const page = (id: string, url: string, extra: Partial<Snapshot> = {}): Snapshot => ({
    id, url, kind: "forum", title: id, markdown: `snip\n\nFetched page text\nbody a\nbody b`,
    retrieval: { channel: "organic", rank: 1, snippet: "snip", page: { markdown: "body a\nbody b" } }, ...extra,
  } as Snapshot);
  const set: SnapshotSet = {
    id: "base",
    context: { o1: ["r", "q"], o2: ["r", "s"] },
    snapshots: {
      r: page("r", "https://www.reddit.com/r/columbia/comments/1/clubs_x/"),
      q: page("q", "https://www.quora.com/x"),
      s: { ...page("s", "https://www.reddit.com/r/columbia/comments/2/clubs_y/"), retrieval: { channel: "organic", rank: 6, snippet: "snip" }, markdown: "snip" } as Snapshot,
    },
  };
  const { set: out, edited, urls } = editThirdParty(set, GROUPS.reddit!, "MENTION", "after");
  assert.equal(edited, 1);
  assert.deepEqual(urls, ["https://www.reddit.com/r/columbia/comments/1/clubs_x/"]);
  assert.deepEqual(out.context, { o1: ["r~offsite", "q"], o2: ["r~offsite", "s"] });
  assert.match(out.snapshots["r~offsite"]!.markdown, /^snip\n\nFetched page text\nbody a\n\nMENTION\n\nbody b$/);
  assert.equal(set.snapshots.r!.markdown.includes("MENTION"), false);
});

test("placements: top first, end last inside the cap, after cut off on a full page", () => {
  const full = "line\n".repeat(600).slice(0, 2500);
  assert.ok(insertMention(full, "MENTION", "top").startsWith("MENTION"));
  const end = insertMention(full, "MENTION", "end");
  assert.ok(end.endsWith("MENTION") && end.length <= 2500);
  assert.ok(!insertMention(full, "MENTION", "after").includes("MENTION"));
  assert.ok(insertMention("short page", "MENTION", "after").endsWith("MENTION"));
});

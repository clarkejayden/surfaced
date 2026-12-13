import assert from "node:assert/strict";
import { test } from "node:test";
import { applyWithAgent } from "./agent.js";
import type { GitHub } from "./github.js";
import type { MessagesClient } from "../pipeline/identify.js";

const fix = { id: "faq", title: "Add a FAQ", where: "Your website", text: "## Do you take walk-ins?\nYes, every night." };
const business = { id: "quad", name: "Quad", website: "https://joinquad.ai" };

function fakeGitHub(opened: Array<{ files: Record<string, string>; base: string; branch: string }>): GitHub {
  return {
    repos: async () => [
      { full_name: "someone/other", default_branch: "main", html_url: "", private: false },
      { full_name: "quad/joinquad-web", default_branch: "main", html_url: "https://github.com/quad/joinquad-web", private: true },
    ],
    repo: async (n) => ({ full_name: n, default_branch: "main", html_url: `https://github.com/${n}`, private: true }),
    tree: async () => ["app/page.tsx", "package.json", "public/logo.png"],
    read: async (_r, p) => (p === "app/page.tsx" ? "<main>\n  <Hero />\n</main>" : undefined),
    openPullRequest: async (_r, o) => (opened.push(o), { url: "https://github.com/quad/joinquad-web/pull/7", number: 7, sha: "abc" }),
    previewUrl: async () => "https://joinquad-web-git-surfaced.vercel.app",
  };
}

/** Claude, scripted: read the page, edit it, open the PR. */
function fakeClaude(): MessagesClient {
  const turns = [
    [{ type: "tool_use", id: "t1", name: "read_file", input: { path: "app/page.tsx", looking_for: "the homepage layout" } }],
    [{ type: "tool_use", id: "t2", name: "edit_file", input: { path: "app/page.tsx", old_text: "  <Hero />\n", new_text: "  <Hero />\n  <section><h2>Do you take walk-ins?</h2><p>Yes, every night.</p></section>\n" } }],
    [{ type: "tool_use", id: "t3", name: "open_pull_request", input: { title: "Add a FAQ to the homepage", summary: "Added the FAQ under the hero." } }],
  ];
  let i = 0;
  return { beta: { messages: { create: (async () => ({ stop_reason: "tool_use", content: turns[i++] })) as never } } };
}

test("GitHub host: asks, edits with Claude, opens a PR on a new branch and shows the preview", async () => {
  const opened: Array<{ files: Record<string, string>; base: string; branch: string }> = [];
  const asked: string[] = [];
  const activities: string[] = [];
  const r = await applyWithAgent(
    { business, fix },
    {
      note: (_m, a) => a && activities.push(a.kind === "agent" ? `${a.kind}:${a.action}` : a.kind),
      ask: async (q) => (asked.push(q.title), q.title.startsWith("Is everything") ? "yes" : q.title.startsWith("Where") ? "github" : q.options[0]!.value),
    },
    { github: fakeGitHub(opened), client: fakeClaude(), screenshot: async () => "data:image/jpeg;base64,x", previewPollMs: 1 },
  );
  assert.equal(r.status, "pr");
  assert.equal(r.repo, "quad/joinquad-web"); // ranked first: it names the business
  assert.equal(r.preview_url, "https://joinquad-web-git-surfaced.vercel.app");
  assert.equal(opened.length, 1);
  assert.equal(opened[0]!.base, "main");
  assert.match(opened[0]!.branch, /^surfaced\/faq-/);
  assert.match(opened[0]!.files["app/page.tsx"]!, /walk-ins/);
  assert.deepEqual(asked.slice(0, 3), ["Is everything in this text true?", "Where is Quad's website hosted?", "Which repo is your website?"]);
  assert.ok(activities.includes("pr"));
  assert.equal(activities.filter((a) => a === "screenshot").length, 2); // before and after
});

test("nothing happens unless the owner confirms the facts", async () => {
  const opened: Array<{ files: Record<string, string>; base: string; branch: string }> = [];
  const r = await applyWithAgent({ business, fix }, { note: () => {}, ask: async () => "no" }, { github: fakeGitHub(opened), client: fakeClaude(), screenshot: async () => undefined });
  assert.equal(r.status, "stopped");
  assert.equal(opened.length, 0);
});

test("Google Business Profile fixes are guided, never logged into", async () => {
  const r = await applyWithAgent({ business, fix: { ...fix, where: "Google Business Profile" } }, { note: () => {}, ask: async () => "yes" }, { screenshot: async () => undefined });
  assert.equal(r.status, "guided");
  assert.equal(r.place?.label, "Google Business Profile");
});

test("Wix hands over to the snippet", async () => {
  const r = await applyWithAgent({ business, fix }, { note: () => {}, ask: async (q) => (q.title.startsWith("Where") ? "wix" : "yes") }, { screenshot: async () => undefined });
  assert.equal(r.status, "snippet");
});

test("GitHub not connected: shows Connect, waits for the owner, then carries on with their account", async () => {
  const opened: Array<{ files: Record<string, string>; base: string; branch: string }> = [];
  const kinds: string[] = [];
  let checks = 0;
  const r = await applyWithAgent(
    { business, fix, connection_key: "k" },
    { note: (_m, a) => a && kinds.push(a.kind), ask: async (q) => (q.title.startsWith("Where") ? "github" : q.title.startsWith("Is everything") ? "yes" : q.options[0]!.value) },
    {
      // Not connected on the first two looks; the owner connects on the third.
      connectedGitHub: async () => (++checks >= 3 ? { github: fakeGitHub(opened), login: "quad-dev" } : undefined),
      connectUrl: "https://surfaced.example/api/connect/github?key=k",
      connectPollMs: 1,
      client: fakeClaude(),
      screenshot: async () => undefined,
      previewPollMs: 1,
    },
  );
  assert.equal(r.status, "pr");
  assert.ok(kinds.indexOf("connect") >= 0 && kinds.indexOf("connected") > kinds.indexOf("connect"));
  assert.equal(opened.length, 1);
});

test("GitHub sign-in not set up and not connected: guided, no PR", async () => {
  const r = await applyWithAgent({ business, fix }, { note: () => {}, ask: async (q) => (q.title.startsWith("Where") ? "github" : "yes") }, { connectedGitHub: async () => undefined, screenshot: async () => undefined });
  assert.equal(r.status, "guided");
});

import { detectBuilder, hasSnippet } from "../sites/detect.js";
test("install guide: tells builders apart and finds the line", () => {
  assert.equal(detectBuilder('<img src="https://static.wixstatic.com/media/x.jpg">'), "wix");
  assert.equal(detectBuilder('<link href="https://static1.squarespace.com/static/x.css">'), "squarespace");
  assert.equal(detectBuilder('<script src="/wp-content/themes/x.js">'), "wordpress");
  assert.equal(detectBuilder("<html><body>hi</body></html>"), "other");
  assert.equal(detectBuilder(`<script src="/_next/static/x.js">`), "code");
  assert.ok(hasSnippet('<script async src="https://surfaced.app/s/s_abc.js"></script>', "s_abc"));
  assert.ok(!hasSnippet("<html></html>", "s_abc"));
});

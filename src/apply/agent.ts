/**
 * The Apply agent (Ascend): applies one fix for the owner, asking only what it
 * needs, and shows every step as it goes.
 *
 *  1. Looks at the site as guests see it (a screenshot in String's browser).
 *  2. Asks where the site lives, and has the owner confirm the facts in the text.
 *  3. Does the work:
 *     - GitHub (Vercel, Netlify, …): Claude reads the repo, edits the page the
 *       text belongs on, and opens a pull request. Never pushes to the default
 *       branch: the owner merges. When the host posts a preview deployment, the
 *       agent screenshots it, so the owner sees the change before it's live.
 *     - Wix, Squarespace, WordPress: hands over to one-click publish through
 *       the Surfaced snippet (src/sites).
 *     - Google Business Profile, Yelp, …: guided: the exact text and where it
 *       goes. We never log in to an owner's accounts.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { Activity, QuestionOption } from "../pipeline/activity.js";
import type { MessagesClient } from "../pipeline/identify.js";
import type { GitHub } from "./github.js";

export interface ApplyFix {
  id: string;
  title: string;
  why?: string;
  where: string;
  text: string;
}

export interface ApplyInput {
  business: { id: string; name: string; website?: string };
  fix: ApplyFix;
  /** The owner's browser's connection key: their connected accounts are stored under it (src/apply/connections.ts). */
  connection_key?: string;
}

export interface ApplyIO {
  note: (message: string, activity?: Activity) => void;
  ask: (q: { title: string; description?: string; options: QuestionOption[] }) => Promise<string>;
}

export interface ApplyDeps {
  github?: GitHub;
  /** The owner's connected GitHub, if they've connected it (checked again while waiting for them). */
  connectedGitHub?: () => Promise<{ github: GitHub; login?: string } | undefined>;
  /** Where the owner connects GitHub (our OAuth start), when sign-in is set up. */
  connectUrl?: string;
  /** How long to wait for the owner to connect, and how often to look. */
  connectWaitMs?: number;
  connectPollMs?: number;
  client?: MessagesClient;
  screenshot?: (url: string) => Promise<string | undefined>;
  /** How long to wait for a preview deployment, and how often to look. */
  previewWaitMs?: number;
  previewPollMs?: number;
}

export interface ApplyResult {
  status: "pr" | "snippet" | "guided" | "stopped" | "failed";
  message: string;
  host?: string;
  repo?: string;
  pr_url?: string;
  preview_url?: string;
  files?: string[];
  place?: { label: string; link?: string; how: string };
}

/** Places that aren't the owner's website, with where the text goes. */
const PLACES: Array<[RegExp, { label: string; link?: string; how: string }]> = [
  [/google/i, { label: "Google Business Profile", link: "https://business.google.com/", how: "Paste it into your profile's description, and update hours or attributes to match." }],
  [/yelp/i, { label: "Yelp", link: "https://biz.yelp.com/", how: "Update your business details and hours to match." }],
  [/opentable/i, { label: "OpenTable", link: "https://restaurant.opentable.com/", how: "Update your profile to match." }],
  [/resy/i, { label: "Resy", link: "https://os.resy.com/", how: "Update your venue details to match." }],
];

export const HOSTS: QuestionOption[] = [
  { value: "github", label: "GitHub (Vercel, Netlify or similar)", description: "Your site's code is in a GitHub repo. I'll open a pull request for you to merge." },
  { value: "wix", label: "Wix" },
  { value: "squarespace", label: "Squarespace" },
  { value: "wordpress", label: "WordPress" },
  { value: "other", label: "Something else or not sure" },
];

const YES = "yes";

export async function applyWithAgent(input: ApplyInput, io: ApplyIO, deps: ApplyDeps = {}): Promise<ApplyResult> {
  const { business, fix } = input;
  const shoot = deps.screenshot ?? (async (url: string) => (await import("../engines/string.js")).screenshotPage(url).catch(() => undefined));

  // 1. Where the text goes. Somewhere that isn't the website: guided, after the facts are confirmed.
  const elsewhere = /website|site|page|homepage/i.test(fix.where) ? undefined : PLACES.find(([re]) => re.test(fix.where))?.[1];

  if (!elsewhere && business.website) {
    io.note(`Looking at ${hostOf(business.website)} as a guest sees it`, { kind: "agent", action: "read", text: business.website, looking_for: "where this text belongs" });
    const before = await shoot(business.website);
    if (before) io.note("Your site now", { kind: "screenshot", url: business.website, image: before, label: "Before" });
  }

  // 2. The facts, always first: nothing goes anywhere until the owner says the text is true.
  const ok = await io.ask({
    title: "Is everything in this text true?",
    description: `“${excerpt(fix.text, 280)}” I'll only publish what you confirm.`,
    options: [
      { value: YES, label: "Yes, it's all true" },
      { value: "no", label: "No, I'll fix the text first" },
    ],
  });
  if (ok !== YES) return { status: "stopped", message: "Stopped: edit the text so every fact is true, then apply it again." };

  if (elsewhere) {
    io.note(`This one goes on ${elsewhere.label}. I don't log in to your accounts, so here's exactly what to paste and where.`, { kind: "agent", action: "note", text: elsewhere.label });
    return { status: "guided", message: `Paste it on ${elsewhere.label}.`, place: elsewhere };
  }

  // 3. Where the site lives.
  const host = await io.ask({ title: `Where is ${business.name}'s website hosted?`, description: "So I know how to make the change.", options: HOSTS });
  const label = HOSTS.find((h) => h.value === host)?.label ?? host;

  if (host === "wix" || host === "squarespace" || host === "wordpress") {
    io.note(`${label}: one line of Surfaced code in your site's header, then every fix publishes in one click and undoes in one click.`, { kind: "agent", action: "note", text: host });
    return { status: "snippet", host, message: `On ${label}, fixes publish through the Surfaced snippet.` };
  }
  if (host !== "github") {
    return { status: "guided", host, message: "Paste the text onto your homepage or About page.", place: { label: "Your website", how: "Paste it onto your homepage or About page, as text guests can read." } };
  }

  // 4. GitHub: the owner's own account, connected here. Then pick the repo, let Claude make the change, open a pull request.
  const gh = deps.github ?? (await connectGitHub(io, deps));
  if (!gh) {
    io.note("GitHub isn't connected, so I can't open the pull request myself.", { kind: "agent", action: "note", text: "no-github" });
    return { status: "guided", host, message: "Connect GitHub to let the agent open a pull request.", place: { label: "Your website's code", how: "Add the text to your homepage or About page, then deploy." } };
  }
  io.note("Finding your site's repo on GitHub", { kind: "agent", action: "search", text: "github repos" });
  const repo = await pickRepo(gh, business, io);
  if (!repo) return { status: "failed", host, message: "I couldn't find a repo I can change. Give the token access to your site's repo and try again." };

  const info = await gh.repo(repo);
  const paths = await gh.tree(repo, info.default_branch);
  io.note(`Reading ${repo} (${paths.length} files)`, { kind: "agent", action: "read", text: info.html_url, looking_for: "the page this text belongs on" });

  const change = await editWithClaude({ business, fix, repo, branch: info.default_branch, paths }, gh, io, deps.client);
  if (!change || !Object.keys(change.files).length) return { status: "failed", host, repo, message: "The agent didn't find a safe place to make the change. Nothing was changed." };

  const branch = `surfaced/${slug(fix.id || fix.title)}-${Date.now().toString(36)}`;
  io.note("Opening a pull request for you to review", { kind: "agent", action: "edit", text: Object.keys(change.files).join(", ") });
  const pr = await gh.openPullRequest(repo, {
    base: info.default_branch,
    branch,
    title: change.title,
    message: `${change.title}\n\nApplied by the Surfaced agent: ${fix.title}.`,
    body: `${change.summary}\n\n**The fix:** ${fix.title}${fix.why ? `\n\n**Why:** ${fix.why}` : ""}\n\nThe owner confirmed every fact in this text before it was applied.\n\n_Opened by the Surfaced Apply agent. Nothing goes live until you merge._`,
    files: change.files,
  });
  io.note(`Pull request #${pr.number} is open: nothing goes live until you merge it`, { kind: "pr", url: pr.url, number: pr.number, title: change.title, files: Object.keys(change.files) });

  // 5. The preview: hosts like Vercel build every pull request. Wait a little for it and show it.
  let preview: string | undefined;
  const until = Date.now() + (deps.previewWaitMs ?? 240_000);
  io.note("Waiting for your host to build a preview of the change", { kind: "agent", action: "note", text: "preview" });
  while (Date.now() < until) {
    preview = await gh.previewUrl(repo, pr.sha).catch(() => undefined);
    if (preview) break;
    await new Promise((r) => setTimeout(r, deps.previewPollMs ?? 15_000));
  }
  if (preview) {
    io.note(`Preview is up: ${hostOf(preview)}`, { kind: "agent", action: "read", text: preview, looking_for: "the change, before it's live" });
    const after = await shoot(preview);
    if (after) io.note("With the change", { kind: "screenshot", url: preview, image: after, label: "After (preview)" });
  } else io.note("No preview yet: it'll show on the pull request once your host builds it.", { kind: "agent", action: "note", text: "no-preview" });

  return { status: "pr", host, repo, pr_url: pr.url, preview_url: preview, files: Object.keys(change.files), message: change.summary };
}

/** The owner's GitHub: already connected, or connected now (the agent shows a Connect button and waits). */
async function connectGitHub(io: ApplyIO, deps: ApplyDeps): Promise<GitHub | undefined> {
  const have = await deps.connectedGitHub?.().catch(() => undefined);
  if (have) {
    io.note(`Using your GitHub${have.login ? ` (@${have.login})` : ""}`, { kind: "connected", provider: "github", login: have.login });
    return have.github;
  }
  if (!deps.connectUrl || !deps.connectedGitHub) return undefined;
  io.note("Connect your GitHub so I can open a pull request. I only read the repo you pick and propose changes; you merge.", { kind: "connect", provider: "github", url: deps.connectUrl });
  const until = Date.now() + (deps.connectWaitMs ?? 10 * 60_000);
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, deps.connectPollMs ?? 2_000));
    const now = await deps.connectedGitHub().catch(() => undefined);
    if (now) {
      io.note(`Connected to GitHub${now.login ? ` as @${now.login}` : ""}`, { kind: "connected", provider: "github", login: now.login });
      return now.github;
    }
  }
  return undefined;
}

/** The repo to change: the only one, or the owner's pick (best guesses first). */
async function pickRepo(gh: GitHub, business: ApplyInput["business"], io: ApplyIO): Promise<string | undefined> {
  const repos = await gh.repos().catch(() => []);
  if (!repos.length) return undefined;
  const words = business.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const site = business.website ? hostOf(business.website).split(".")[0] : "";
  const score = (n: string) => (site && n.toLowerCase().includes(site) ? 3 : 0) + words.filter((w) => n.toLowerCase().includes(w)).length;
  const ranked = [...repos].sort((a, b) => score(b.full_name) - score(a.full_name));
  if (ranked.length === 1) return ranked[0]!.full_name;
  const choice = await io.ask({
    title: "Which repo is your website?",
    description: "I'll open a pull request there. Nothing changes until you merge it.",
    options: ranked.slice(0, 6).map((r) => ({ value: r.full_name, label: r.full_name, description: r.private ? "Private" : "Public" })),
  });
  return choice || ranked[0]!.full_name;
}

// ---------- Claude edits the repo ----------

const SYSTEM = `You add one text fix to a local business's website code, so guests and AI assistants (Google AI Mode, ChatGPT) can read it on the site.

You get the fix text the owner confirmed is true, and the repo's file list. Find the page it belongs on (usually the homepage, About or FAQ), read just enough to see how that page is built, and add the text as real visible content in the site's own framework and style (JSX, HTML, Markdown, whatever the page uses). Headings in the text start with "## ". If the text includes a JSON-LD <script>, add it to the page head the way this framework does it.

Rules:
- Keep it small: one or two files. Don't touch dependencies, config, build files or unrelated code.
- Use the owner's text as given. Don't invent or change facts.
- Match the surrounding code's style and components; reuse the site's existing styles rather than adding new CSS where you can.
- Read at most 12 files. Prefer edit_file with a unique old_text over rewriting whole files.
- When done, call open_pull_request once with a short title and a two-sentence summary for the owner of what changed and where.
Keep any text between tool calls to one short sentence: the owner watches it as a step.`;

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "list_files",
    description: "List file paths in the repo, optionally only those containing a substring (e.g. 'page', 'about', '.tsx').",
    strict: true,
    input_schema: { type: "object", properties: { contains: { type: "string" } }, required: ["contains"], additionalProperties: false },
  },
  {
    name: "read_file",
    description: "Read a file from the repo (with your edits so far).",
    strict: true,
    input_schema: { type: "object", properties: { path: { type: "string" }, looking_for: { type: "string", description: "What you want to learn from it, in a few words. The owner sees it." } }, required: ["path", "looking_for"], additionalProperties: false },
  },
  {
    name: "edit_file",
    description: "Replace old_text (must appear exactly once in the file) with new_text.",
    strict: true,
    input_schema: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"], additionalProperties: false },
  },
  {
    name: "create_file",
    description: "Create a new file (only when the site has no fitting place, e.g. a new FAQ component).",
    strict: true,
    input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"], additionalProperties: false },
  },
  {
    name: "open_pull_request",
    description: "Finish: open a pull request with your changes. Call once, at the end.",
    strict: true,
    input_schema: { type: "object", properties: { title: { type: "string" }, summary: { type: "string" } }, required: ["title", "summary"], additionalProperties: false },
  },
];

const MAX_READS = 12;
const MAX_TURNS = 20;

export async function editWithClaude(
  ctx: { business: ApplyInput["business"]; fix: ApplyFix; repo: string; branch: string; paths: string[] },
  gh: GitHub,
  io: ApplyIO,
  client?: MessagesClient,
): Promise<{ title: string; summary: string; files: Record<string, string> } | undefined> {
  if (!client) {
    const sdk: string = "@anthropic-ai/sdk";
    // An explicit timeout: without one the SDK refuses a non-streaming call with max_tokens this high
    // ("Streaming is required for operations that may take longer than 10 minutes").
    client = new ((await import(sdk)) as typeof import("@anthropic-ai/sdk")).default({ timeout: 10 * 60_000 });
  }
  const files: Record<string, string> = {};
  const original: Record<string, string | undefined> = {};
  const load = async (p: string) => (p in files ? files[p] : p in original ? original[p] : (original[p] = await gh.read(ctx.repo, p, ctx.branch)));
  const listing = ctx.paths.filter((p) => !/(^|\/)(node_modules|\.git|dist|build|\.next)\//.test(p) && !/\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|lock|map)$/i.test(p));
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: `Business: ${ctx.business.name}${ctx.business.website ? ` (${ctx.business.website})` : ""}\nRepo: ${ctx.repo} (branch ${ctx.branch})\n\nThe fix: ${ctx.fix.title}\nWhere it goes: ${ctx.fix.where}\n${ctx.fix.why ? `Why: ${ctx.fix.why}\n` : ""}\nThe text (confirmed true by the owner):\n"""\n${ctx.fix.text}\n"""\n\nFiles (${listing.length}${listing.length > 400 ? ", first 400" : ""}):\n${listing.slice(0, 400).join("\n")}`,
    },
  ];
  let reads = 0;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 32000,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      tools,
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error("The apply agent declined");
    messages.push({ role: "assistant", content: res.content });
    for (const b of res.content) if (b.type === "text" && b.text.trim()) io.note(b.text.trim(), { kind: "agent", action: "note", text: b.text.trim() });
    const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!calls.length) break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const c of calls) {
      const a = c.input as Record<string, string>;
      const reply = (content: string, is_error = false) => results.push({ type: "tool_result", tool_use_id: c.id, content, ...(is_error ? { is_error } : {}) });
      if (c.name === "open_pull_request") {
        if (!Object.keys(files).length) {
          reply("You haven't changed any files yet.", true);
          continue;
        }
        return { title: a.title || ctx.fix.title, summary: a.summary || "", files };
      }
      if (c.name === "list_files") {
        const hits = listing.filter((p) => p.toLowerCase().includes((a.contains ?? "").toLowerCase()));
        reply(hits.slice(0, 300).join("\n") || "No files match.");
      } else if (c.name === "read_file") {
        if (reads >= MAX_READS) {
          reply(`You've read ${MAX_READS} files; make the change now.`, true);
          continue;
        }
        reads++;
        io.note(`Reading ${a.path}`, { kind: "agent", action: "read", text: a.path!, ...(a.looking_for ? { looking_for: a.looking_for } : {}) });
        const text = await load(a.path!);
        reply(text === undefined ? "No such file." : text.length > 40_000 ? `${text.slice(0, 40_000)}\n… (cut at 40,000 characters)` : text, text === undefined);
      } else if (c.name === "edit_file") {
        const text = await load(a.path!);
        const n = text === undefined ? 0 : text.split(a.old_text!).length - 1;
        if (n !== 1) {
          reply(text === undefined ? "No such file." : `old_text appears ${n} times; it must appear exactly once.`, true);
          continue;
        }
        files[a.path!] = text!.replace(a.old_text!, () => a.new_text!);
        io.note(`Edited ${a.path}`, { kind: "agent", action: "edit", text: a.path!, additions: lines(a.new_text!), deletions: lines(a.old_text!) });
        reply("Done.");
      } else if (c.name === "create_file") {
        if ((await load(a.path!)) !== undefined) {
          reply("That file exists: use edit_file.", true);
          continue;
        }
        files[a.path!] = a.content!;
        io.note(`Created ${a.path}`, { kind: "agent", action: "edit", text: a.path!, additions: lines(a.content!), deletions: 0 });
        reply("Created.");
      } else reply(`Unknown tool ${c.name}`, true);
    }
    messages.push({ role: "user", content: results });
  }
  return undefined;
}

// ---------- helpers ----------

const lines = (s: string) => (s ? s.split("\n").length : 0);
const excerpt = (s: string, n: number) => {
  const t = s.replace(/<script[\s\S]*?<\/script>/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "fix";
export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

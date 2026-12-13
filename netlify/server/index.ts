/**
 * Netlify Server entry (long-running Node.js process). Handles every path the
 * static site (web/dist) doesn't claim.
 *
 *   GET  /api/health                     -> { ok, engines }
 *   GET  /api/sample                     -> sample DashboardData (made-up business)
 *   POST /api/runs { business, website?, mode?, fresh? } -> { run_id, sample } (fresh: re-check, no cached answers)
 *   GET  /api/runs/:id                   -> { status, result?, error? }
 *   GET  /api/runs/:id/events (WS)       -> ProgressEvent stream, replaying past events first
 *   GET  /api/runs/:id/events (no WS)    -> ProgressEvent[] so far (polling fallback)
 *   GET  /api/audits                     -> saved live audit batches (summaries), for `npm run sync-audits`
 *   GET  /api/audits/:business/:stamp    -> one batch with its four export files
 *   POST /api/sites { business_id, business_name } -> install: { site_key, owner_token, snippet_src }
 *   GET  /api/sites/:key                 -> where it's installed and what's published
 *   POST /api/sites/:key/publish         -> publish a fix (x-surfaced-token: the owner's token)
 *   DELETE /api/sites/:key/publish[/:fix] -> undo
 *   GET  /s/:key.js                      -> the snippet the owner pastes once; GET /s/:key/seen: install check
 *   POST /api/preview { url, fixes }     -> the real page, rendered via String, with the fixes applied
 *   GET  /demo/:business                 -> the demo restaurant's homepage, running the snippet
 *   GET  /api/monitor/:business          -> { points (history), alerts (latest vs previous check), watching, next_check }
 *   POST /api/monitor/:business/watch    -> { weekly?, day?, hour?, business_name?, website? } weekly schedule
 *   POST /api/monitor/run-due            -> start the weekly checks that are due (hourly scheduled function)
 *   POST /api/facts/:business { draft, facts } -> confirm the owner's facts, save them, check AI against them now
 *   GET  /api/journey/:business          -> the fix journey: { journey, step, recheck_at }
 *   POST /api/journey/:business/start { business_name, website, ... } -> copy the site now (reports from before journeys)
 *   POST /api/journey/:business/scan     -> read the site again now and look for the change in Google
 *   POST /api/journey/:business/ignore   -> "that's not my change": keep watching for the real one
 *   POST /api/diagnose { business, area, answers, recheck? } -> { run_id }: why AI still leaves the business out, and what's in reach
 *   GET  /api/connect/github?key=        -> GitHub sign-in for this browser's connection key (the owner's own account)
 *   GET  /api/connect/github/callback    -> stores the owner's token under the key, closes the window
 *   GET  /api/connect/github/status?key= -> { ready (sign-in set up), connected, login }
 *   POST /api/site-check { url, site_key? } -> { loaded, builder, found }: what the site is built with, and whether the Surfaced line is on it
 *   POST /api/apply-agent { business, fix, connection_key? } -> { run_id }: the Apply agent (asks where the site lives, opens a PR / hands over / guides)
 *   POST /api/runs/:id/answer { question_id, value } -> answer the question a run is waiting on (the agent's, inside the check)
 *   POST /api/simulate { report, text }  -> 202 { job_id }
 *   GET  /api/simulate/:job_id           -> simulation status and completed result
 *   GET  /api/billing/:business          -> { billing (payments on?), pro, pro_until, price }
 *   POST /api/billing/checkout { business_id, business_name, return_to? } -> { purchase_url } (Whop hosted checkout)
 *   POST /api/whop/webhook               -> Whop payment.succeeded: the business goes Pro for a month
 *
 * With WHOP_API_KEY set, publishing a fix (the agent changing the owner's site) needs Pro: 402 otherwise.
 *
 * Without engine keys, a run replays the sample dashboard with a paced feed,
 * flagged `sample: true`, so the stage demo never depends on a live call.
 * Runs live in memory. Upstream uses stickySessions to keep a client on the
 * instance that holds its run; that is Pro-only, so this fork leaves it off.
 */
import { getWebSockets, onShutdown, upgradeWebSocket, type Config, type WebSocket } from "@netlify/server";
import { sampleDashboard } from "../../src/fixtures/sample-dashboard.js";
import { answerActivity, type Activity } from "../../src/pipeline/activity.js";
import type { FactSheetDraft } from "../../src/accuracy/factsheet.js";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { pickEngines, runOnboarding } from "../../src/pipeline/run.js";
import type { Question } from "../../src/pipeline/identify.js";
import { isProfileId, parseGrid, type CustomGrid, type ProfileId } from "../../src/pipeline/profiles.js";
import { loadPrompts } from "../../src/shared/prompts.js";
import { testChange, TestChangeError, type TestChangeResult } from "../../src/pipeline/test-change.js";
import type { ProgressEvent } from "../../src/shared/types.js";

export const config: Config = {
  region: "cmh", // US region; the other option is "fra"
  // stickySessions needs Netlify Pro; this fork deploys on Free, so a run's
  // WebSocket can miss its instance on a cold start (see the polling fallback).
  // Curated demo caches, so CACHE_ONLY=1 runs need no live calls on stage.
  // Only the flat cache layout: shipping cache/real's 2a/2b handoff
  // sub-folders kept Netlify Server from starting ("no handler exported
  // within 10000ms"). The Pastis plan is computed at build time instead
  // (scripts/build-plan.ts -> web/dist/plans/pastis.json).
  includedFiles: ["../../cache/*/*.json"],
};

interface Run {
  status: "running" | "done" | "error";
  sample: boolean;
  events: ProgressEvent[];
  sockets: Set<WebSocket>;
  result?: DashboardData;
  error?: string;
  /** The question the run is waiting on, if any, and how to answer it. */
  pending?: { id: string; question: Question; answer: (value: string) => void };
}
const runs = new Map<string, Run>();

type SimulationJob = { expires: number } & (
  | { status: "running" }
  | { status: "done"; result: TestChangeResult }
  | { status: "error"; error: string }
);
const simulationJobs = new Map<string, SimulationJob>();
const SIMULATION_JOB_TTL_MS = 15 * 60_000;

function emit(runId: string, step: ProgressEvent["step"], message: string, data?: unknown) {
  const run = runs.get(runId);
  if (!run) return;
  const event: ProgressEvent = { run_id: runId, step, message, at: new Date().toISOString(), data };
  run.events.push(event);
  for (const s of run.sockets) s.send(JSON.stringify(event));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The sample report's fact question ids, in the owner's words. */
const SAMPLE_FACTS: Record<string, string> = {
  friday_close: "Friday closing time",
  vegetarian: "Vegetarian options",
  address: "Address",
  phone: "Phone number",
  monday: "Monday hours",
  price: "Typical main course price",
  reservations: "Reservations",
  wheelchair: "Wheelchair access",
};

/** The sample run: the same steps a live run streams, paced for the screen. */
async function replaySample(runId: string): Promise<DashboardData> {
  const data = sampleDashboard(await loadPrompts());
  const say = async (step: ProgressEvent["step"], message: string, ms = 700, extra?: unknown) => {
    emit(runId, step, message, extra);
    await sleep(ms);
  };
  await say("scrape", `Looking up ${data.business.name} near ${data.area}… (sample data)`);
  await say("scrape", `Wrote ${Math.min(10, data.prompts.length)} questions guests ask (sample data)`, 600, {
    kind: "questions",
    area: data.area,
    items: data.prompts.slice(0, 10).map((p) => p.text),
  } satisfies Activity);
  const me = data.business.name;
  const rivals = data.ladder.map((r) => r.name).filter((n) => n !== me);
  await say("scrape", `Found ${me} at ${data.business.address}, rated ${data.business.rating}`, 700, {
    kind: "found",
    name: me,
    address: data.business.address,
    rating: data.business.rating,
  } satisfies Activity);
  await say("scrape", `${rivals.length} places nearby compete for the same customers`, 700, { kind: "rivals", names: rivals.slice(0, 6), total: rivals.length } satisfies Activity);
  // A made-up map for the made-up business: rivals spread around the Meatpacking District.
  const centre = { lat: 40.7406, lng: -74.0063 };
  const sampleMap = {
    you: { name: me, ...centre, rating: data.business.rating },
    rivals: rivals.slice(0, 10).map((name, i) => {
      const angle = (i * 137.5 * Math.PI) / 180;
      const r = 0.0025 + (i % 4) * 0.0012;
      return { name, lat: centre.lat + r * Math.sin(angle), lng: centre.lng + r * 1.3 * Math.cos(angle), rating: 4 + ((i * 3) % 9) / 10, ai: i < 5 };
    }),
  };
  data.map = sampleMap;
  await say("scrape", `${rivals.length} rivals on the map around you (sample data)`, 1800, { kind: "map", ...sampleMap } satisfies Activity);
  // Made-up reviews for the made-up business, so the reviews step shows without a Google key.
  await say("scrape", "Read 3 of your Google reviews (sample data)", 600, {
    kind: "reviews",
    sample: true,
    rating: data.business.rating,
    count: 412,
    reviews: [
      { author: "Sample guest", rating: 5, text: "Great raw bar and a lively room. The staff found us a table on a busy Friday.", when: "a week ago" },
      { author: "Sample guest", rating: 4, text: "Good brunch and strong coffee. It gets loud after 9pm, so come early if you want to talk.", when: "a month ago" },
      { author: "Sample guest", rating: 5, text: "Our go-to for a birthday dinner nearby. Book ahead on weekends.", when: "2 months ago" },
    ],
  } satisfies Activity);
  await say("scrape", "Read your website (1,240 words)", 700, { kind: "page", url: "https://harbortestkitchen.example", ok: true, words: 1240 } satisfies Activity);
  const shown = data.answers.slice(0, 8);
  await say("audit", `Asking Google AI Mode and ChatGPT ${data.visibility.rows.total} questions customers ask…`, 500, {
    kind: "plan",
    total: shown.length,
    engines: ["google_ai_mode", "chatgpt"],
  } satisfies Activity);
  // The sample's fact checks, interleaved with the answers as a live run would: one after every two answers.
  const facts = (data.accuracy?.items ?? []).map((f): Activity => ({
    kind: "fact",
    question_id: f.question_id,
    fact: SAMPLE_FACTS[f.question_id] ?? f.question_id,
    question: `${SAMPLE_FACTS[f.question_id] ?? f.question_id} at ${me}?`,
    engine: "google_ai_mode",
    label: f.label,
    label_text: f.label_text,
    said: f.said ?? null,
    truth: f.truth,
  }));
  for (const [i, a] of shown.entries()) {
    const others = a.named.filter((n) => n !== me).length;
    const activity = answerActivity({ engine: a.engine, query: a.prompt, text: a.text, citations: a.citations, named: a.named, target: me, done: i + 1, of: shown.length });
    await say("audit", `${a.engine === "chatgpt" ? "ChatGPT" : "Google AI Mode"}: “${a.prompt}” → ${a.named_target ? "named you" : `named ${others} other places, not you`}`, 900, activity);
    for (const f of i % 2 === 1 ? facts.splice(0, 2) : []) await say("accuracy", `Checked your ${f.kind === "fact" ? f.fact.toLowerCase() : "facts"}`, 500, f);
  }
  for (const f of facts) await say("accuracy", `Checked your ${f.kind === "fact" ? f.fact.toLowerCase() : "facts"}`, 400, f);
  await say("audit", data.visibility.headline_text);
  await say("simulate", `Testing ${data.fixes?.length ?? 3} fixes in the simulator…`, 900);
  emit(runId, "done", "Your results are ready");
  return data;
}

/** After a live check: keep a copy of the business's site, so the fix journey can spot the owner's change. */
async function copyAfterCheck(d: DashboardData, website?: string) {
  const site = d.business.website ?? website;
  if (!site || !/^https?:\/\//.test(site)) return;
  try {
    const journey = await import("../../src/pipeline/journey.js");
    await journey.recopyAfterCheck({ business_id: d.business.id, business_name: d.business.name, website: site, profile: d.profile, grid: d.grid }, await journey.stringCheckers());
  } catch (err) {
    console.error("[journey] couldn't copy the site:", err instanceof Error ? err.message : err);
  }
}

/** How long a run waits for the owner before taking the first option. */
const ANSWER_WAIT_MS = 10 * 60_000;

/** Ask the owner inside the check: the question goes out as an event and the run waits for POST /answer. */
function asker(runId: string) {
  return (question: Question) =>
    new Promise<string>((resolve) => {
      const run = runs.get(runId)!;
      const id = crypto.randomUUID().slice(0, 8);
      const done = (value: string) => {
        clearTimeout(timer);
        if (run.pending?.id !== id) return;
        run.pending = undefined;
        const label = question.options.find((o) => o.value === value)?.label ?? value;
        emit(runId, "scrape", `You picked ${label}`, { kind: "answered", id, label } satisfies Activity);
        resolve(value);
      };
      const timer = setTimeout(() => done(question.options[0]?.value ?? ""), ANSWER_WAIT_MS);
      run.pending = { id, question, answer: done };
      emit(runId, "scrape", question.title, { kind: "question", id, ...question } satisfies Activity);
    });
}

async function startRun(runId: string, body: { business: string; website?: string; mode?: "fast" | "full"; fresh?: boolean; profile?: ProfileId; grid?: CustomGrid }) {
  const run = runs.get(runId)!;
  try {
    run.result = run.sample
      ? await replaySample(runId)
      : await runOnboarding({
          ...body,
          emit: (step, message, data) => emit(runId, step, message, data),
          ask: asker(runId),
          onBatch: async (batch) => (await import("../../src/pipeline/audit-store.js")).saveBatch(batch),
        });
    run.status = "done";
    // Every business with a live check is watched weekly by default (the owner can change or stop it).
    const d = run.result as DashboardData;
    if (!run.sample && d?.business?.id) {
      const { ensureWatch } = await import("../../src/pipeline/watch.js");
      await ensureWatch(d.business.id, d.business.name, d.business.website ?? body.website, d.profile, d.grid).catch(() => undefined);
      void copyAfterCheck(d, body.website);
    }
  } catch (err) {
    run.status = "error";
    run.error = err instanceof Error ? err.message : String(err);
    emit(runId, "error", "Something went wrong while checking. Try again, or use the sample.", { error: run.error });
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname === "/api/health") return json({ ok: true, engines: pickEngines("full") });

  if (url.pathname === "/api/sample") return json(sampleDashboard(await loadPrompts()));

  if (url.pathname === "/api/runs" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { business?: string; website?: string; mode?: "fast" | "full"; sample?: boolean; fresh?: boolean; profile?: unknown; grid?: unknown };
    if (body.profile !== undefined && !isProfileId(body.profile)) return json({ error: "profile must be restaurant, quad or experience" }, 400);
    const business = body.business?.trim();
    if (!business) return json({ error: "business is required" }, 400);
    const runId = crypto.randomUUID();
    const sample = body.sample === true || pickEngines("fast").length === 0;
    runs.set(runId, { status: "running", sample, events: [], sockets: new Set() });
    void startRun(runId, { business, website: body.website, mode: body.mode === "full" ? "full" : "fast", fresh: body.fresh === true, profile: isProfileId(body.profile) ? body.profile : undefined, grid: parseGrid(body.grid) });
    return json({ run_id: runId, sample }, 202);
  }

  // Why didn't it improve? The diagnosis agent, run like a check: live steps, then the result.
  if (url.pathname === "/api/diagnose" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const b = body.business as { name?: unknown; website?: unknown; domains?: unknown } | undefined;
    const answers = Array.isArray(body.answers) ? body.answers.slice(0, 200) : [];
    if (!b || typeof b.name !== "string" || !answers.length) return json({ error: "business and answers are required" }, 400);
    const str = (x: unknown, n = 400) => (typeof x === "string" ? x.slice(0, n) : "");
    const input = {
      business: { name: str(b.name, 120), website: str(b.website) || undefined, domains: Array.isArray(b.domains) ? b.domains.filter((x): x is string => typeof x === "string").slice(0, 5) : [] },
      area: str(body.area, 80),
      answers: answers.map((a: Record<string, unknown>) => ({
        prompt_id: str(a.prompt_id, 60),
        prompt: str(a.prompt),
        named_target: a.named_target === true,
        named: Array.isArray(a.named) ? a.named.filter((x): x is string => typeof x === "string").slice(0, 10) : [],
        citations: Array.isArray(a.citations) ? (a.citations as Array<Record<string, unknown>>).slice(0, 12).map((c) => ({ url: str(c.url, 500), title: str(c.title, 200) || undefined })).filter((c) => /^https?:\/\//.test(c.url)) : [],
      })),
      recheck:
        body.recheck && typeof body.recheck === "object"
          ? { before: Number((body.recheck as Record<string, unknown>).before) || 0, after: Number((body.recheck as Record<string, unknown>).after) || 0, questions: Number((body.recheck as Record<string, unknown>).questions) || 0 }
          : undefined,
    };
    const runId = crypto.randomUUID();
    runs.set(runId, { status: "running", sample: false, events: [], sockets: new Set() });
    void (async () => {
      const run = runs.get(runId)!;
      try {
        const { diagnose } = await import("../../src/pipeline/diagnose.js");
        emit(runId, "audit", "Looking at the questions AI still leaves you out of");
        run.result = (await diagnose(input, (m, a) => emit(runId, "audit", m, a))) as unknown as DashboardData;
        run.status = "done";
        emit(runId, "done", "Your diagnosis is ready");
      } catch (err) {
        run.status = "error";
        run.error = err instanceof Error ? err.message : String(err);
        emit(runId, "error", "Couldn't work out why. Try again.", { error: run.error });
      }
    })();
    return json({ run_id: runId }, 202);
  }

  // Connect your GitHub: the owner's own account, for the Apply agent.
  if (url.pathname.startsWith("/api/connect/github")) {
    const conn = await import("../../src/apply/connections.js");
    const key = url.searchParams.get("key") ?? url.searchParams.get("state") ?? "";
    if (url.pathname === "/api/connect/github/status") {
      const c = conn.validKey(key) ? await conn.getConnection(key) : undefined;
      return json({ ready: conn.githubOAuthReady(), connected: !!c, login: c?.login });
    }
    if (!conn.githubOAuthReady()) return json({ error: "GitHub sign-in isn't set up on this server (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET)" }, 503);
    if (!conn.validKey(key)) return json({ error: "Missing connection key" }, 400);
    if (url.pathname === "/api/connect/github") return Response.redirect(conn.githubAuthorizeUrl(key, url.origin), 302);
    if (url.pathname === "/api/connect/github/callback") {
      const page = (title: string, text: string) =>
        new Response(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;padding:40px;text-align:center"><h2>${title}</h2><p>${text}</p><script>try{window.opener&&window.opener.postMessage({surfaced:"github-connected"},location.origin)}catch(e){}setTimeout(function(){window.close()},1200)</script></body>`, { headers: { "content-type": "text/html; charset=utf-8" } });
      const code = url.searchParams.get("code");
      if (!code) return page("GitHub wasn't connected", "You can close this window and try again.");
      try {
        const { token, login } = await conn.exchangeGitHubCode(code, url.origin);
        await conn.putConnection(key, { provider: "github", token, login, connected_at: new Date().toISOString() });
        return page("GitHub connected", `${login ? `Signed in as @${login}. ` : ""}You can close this window: the agent carries on.`);
      } catch (err) {
        console.error("[connect/github]", err instanceof Error ? err.message : err);
        return page("GitHub wasn't connected", "Something went wrong. Close this window and try again.");
      }
    }
  }

  // The Apply agent (Ascend): asks the owner what it needs, then applies one fix, live.
  if (url.pathname === "/api/apply-agent" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const str = (x: unknown, n = 400) => (typeof x === "string" ? x.slice(0, n) : "");
    const b = (body.business ?? {}) as Record<string, unknown>;
    const f = (body.fix ?? {}) as Record<string, unknown>;
    const conn = await import("../../src/apply/connections.js");
    const key = conn.validKey(body.connection_key) ? body.connection_key : undefined;
    const input = {
      connection_key: key,
      business: { id: str(b.id, 120), name: str(b.name, 120), website: /^https?:\/\//.test(str(b.website)) ? str(b.website) : undefined },
      fix: { id: str(f.id, 120), title: str(f.title, 200), why: str(f.why, 600) || undefined, where: str(f.where, 120), text: str(f.text, 4000) },
    };
    if (!input.business.name || !input.fix.text.trim()) return json({ error: "business and fix are required" }, 400);
    const runId = crypto.randomUUID();
    runs.set(runId, { status: "running", sample: false, events: [], sockets: new Set() });
    void (async () => {
      const run = runs.get(runId)!;
      try {
        const { applyWithAgent } = await import("../../src/apply/agent.js");
        emit(runId, "scrape", "Getting ready to apply your fix");
        const { gitHub } = await import("../../src/apply/github.js");
        const deps = {
          connectedGitHub: async () => {
            const c = key ? await conn.getConnection(key) : undefined;
            return c ? { github: gitHub(c.token), login: c.login } : undefined;
          },
          connectUrl: key && conn.githubOAuthReady() ? `${url.origin}/api/connect/github?key=${key}` : undefined,
        };
        run.result = (await applyWithAgent(input, { note: (m, a) => emit(runId, "scrape", m, a), ask: asker(runId) }, deps)) as unknown as DashboardData;
        run.status = "done";
        emit(runId, "done", "Done");
      } catch (err) {
        run.status = "error";
        run.error = err instanceof Error ? err.message : String(err);
        console.error("[apply-agent]", run.error);
        emit(runId, "error", "The agent hit a problem. Nothing was published.", { error: run.error });
      }
    })();
    return json({ run_id: runId }, 202);
  }

  const one = url.pathname.match(/^\/api\/runs\/([\w-]+)$/);
  if (one) {
    const run = runs.get(one[1]!);
    if (!run) return json({ error: "unknown run" }, 404);
    return json({ status: run.status, sample: run.sample, result: run.result, error: run.error, question: run.pending && { id: run.pending.id, ...run.pending.question } });
  }

  const answer = url.pathname.match(/^\/api\/runs\/([\w-]+)\/answer$/);
  if (answer && req.method === "POST") {
    const run = runs.get(answer[1]!);
    if (!run) return json({ error: "unknown run" }, 404);
    const body = (await req.json().catch(() => ({}))) as { question_id?: unknown; value?: unknown };
    if (!run.pending || run.pending.id !== body.question_id) return json({ error: "That question has already been answered" }, 409);
    const value = String(body.value ?? "");
    if (!run.pending.question.options.some((o) => o.value === value)) return json({ error: "Pick one of the options" }, 400);
    run.pending.answer(value);
    return json({ ok: true });
  }

  // The install guide: what the owner's site is built with, and whether the Surfaced line is on it yet.
  if (url.pathname === "/api/site-check" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { url?: unknown; site_key?: unknown };
    const page = typeof body.url === "string" && /^https?:\/\/[^\s]+$/.test(body.url) ? body.url.slice(0, 500) : "";
    if (!page) return json({ error: "A website address is required" }, 400);
    const key = typeof body.site_key === "string" && /^[\w-]{4,80}$/.test(body.site_key) ? body.site_key : "";
    try {
      const { fetchRenderedHtml } = await import("../../src/engines/string.js");
      const { detectBuilder, hasSnippet } = await import("../../src/sites/detect.js");
      // Opening the page in a real browser also runs the snippet, which reports itself installed.
      const r = await fetchRenderedHtml(page);
      if (r.status >= 400 || !r.html) return json({ loaded: false, builder: null, found: false });
      let found = key ? hasSnippet(r.html, key) : false;
      if (key && !found) {
        const { getSite } = await import("../../src/sites/sites.js");
        found = !!(await getSite(key))?.installed_on;
      }
      return json({ loaded: true, builder: detectBuilder(r.html), found });
    } catch (err) {
      return json({ loaded: false, builder: null, found: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  const events = url.pathname.match(/^\/api\/runs\/([\w-]+)\/events$/);
  if (events) {
    const run = runs.get(events[1]!);
    if (!run) return json({ error: "unknown run" }, 404);
    if (req.headers.get("upgrade") !== "websocket") return json(run.events); // polling fallback
    let upgraded: ReturnType<typeof upgradeWebSocket>;
    try {
      upgraded = upgradeWebSocket(req);
    } catch {
      return json(run.events); // not on Netlify Server (local dev): polling fallback
    }
    const { socket, response } = upgraded;
    socket.addEventListener("open", () => {
      for (const e of run.events) socket.send(JSON.stringify(e));
      run.sockets.add(socket);
    });
    socket.addEventListener("close", () => run.sockets.delete(socket));
    return response;
  }

  if (url.pathname === "/api/audits" && req.method === "GET") {
    try {
      const { listBatches } = await import("../../src/pipeline/audit-store.js");
      return json(await listBatches());
    } catch (err) {
      return json({ error: `Audit store unavailable: ${err instanceof Error ? err.message : String(err)}` }, 503);
    }
  }

  const auditKey = url.pathname.match(/^\/api\/audits\/([\w-]+\/[\w-]+)$/);
  if (auditKey && req.method === "GET") {
    const { getBatch } = await import("../../src/pipeline/audit-store.js");
    const batch = await getBatch(auditKey[1]!).catch(() => undefined);
    return batch ? json(batch) : json({ error: "not found" }, 404);
  }

  // The Surfaced snippet (src/sites): install, publish, the script itself, and exact previews.
  if (url.pathname === "/api/sites" && req.method === "POST") {
    const sites = await import("../../src/sites/sites.js");
    const body = (await req.json().catch(() => ({}))) as { business_id?: string; business_name?: string };
    if (!body.business_id || !/^[a-z0-9_-]+$/.test(body.business_id)) return json({ error: "Missing business" }, 400);
    const { site, owner_token } = await sites.createSite(body.business_id, body.business_name?.slice(0, 120) ?? body.business_id);
    return json({ ...sites.publicSite(site), owner_token, snippet_src: `${url.origin}/s/${site.site_key}.js` }, 201);
  }

  const siteRoute = url.pathname.match(/^\/api\/sites\/([\w-]+)(?:\/publish(?:\/([\w-]+))?)?$/);
  if (siteRoute) {
    const sites = await import("../../src/sites/sites.js");
    const site = await sites.getSite(siteRoute[1]!);
    if (!site) return json({ error: "not found" }, 404);
    if (req.method === "GET" && !url.pathname.includes("/publish")) return json({ ...sites.publicSite(site), snippet_src: `${url.origin}/s/${site.site_key}.js` });
    if (!sites.mayPublish(site, req.headers.get("x-surfaced-token") ?? undefined)) return json({ error: "Only the site's owner can change it." }, 403);
    if (req.method === "DELETE") return json(sites.publicSite(await sites.unpublish(site, siteRoute[2])));
    if (req.method === "POST") {
      const [{ billingEnabled }, plans] = await Promise.all([import("../../src/billing/whop.js"), import("../../src/billing/plans.js")]);
      if (billingEnabled() && !plans.isPro(await plans.getPlan(site.business_id))) {
        return json({ error: "Discover shows what AI says about you. Publishing fixes for you is part of Ascend.", upgrade: true }, 402);
      }
      const { ApplyError, checkFix } = await import("../../src/apply/apply.js");
      try {
        const fix = checkFix(site.business_id, (await req.json().catch(() => ({}))) as Record<string, never>);
        return json(sites.publicSite(await sites.publish(site, fix)), 201);
      } catch (err) {
        if (err instanceof ApplyError) return json({ error: err.message }, err.status);
        throw err;
      }
    }
  }

  const snippet = url.pathname.match(/^\/s\/([\w-]+)(\.js|\/seen)$/);
  if (snippet && req.method === "GET") {
    const sites = await import("../../src/sites/sites.js");
    const site = await sites.getSite(snippet[1]!);
    const cors = { "access-control-allow-origin": "*" };
    if (snippet[2] === "/seen") {
      if (site) await sites.markSeen(site, url.searchParams.get("o"));
      return new Response(null, { status: 204, headers: cors });
    }
    if (!site) return new Response("/* Surfaced: unknown site key */", { status: 404, headers: { ...cors, "content-type": "application/javascript" } });
    const { snippetScript } = await import("../../src/sites/inject.js");
    return new Response(snippetScript(site.published, `${url.origin}/s/${site.site_key}/seen`), {
      headers: { ...cors, "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=30" },
    });
  }

  if (url.pathname === "/api/preview" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { url?: string; fixes?: Array<{ id: string; title: string; text: string }> };
    let page: URL;
    try {
      page = new URL(body.url ?? "", url.origin);
    } catch {
      return json({ error: "That isn't a web address." }, 400);
    }
    if (!/^https?:$/.test(page.protocol)) return json({ error: "That isn't a web address." }, 400);
    const { previewHtml } = await import("../../src/sites/inject.js");
    let html: string;
    const demo = page.origin === url.origin && page.pathname.match(/^\/demo\/([a-z0-9_-]+)\/?$/);
    if (demo) {
      const { renderDemoSite } = await import("../../src/apply/apply.js");
      html = renderDemoSite(demo[1]!, "") ?? "";
    } else {
      const { fetchRenderedHtml } = await import("../../src/engines/string.js");
      const got = await fetchRenderedHtml(page.toString()).catch(() => ({ status: 0, html: "" }));
      if (!got.html || got.status >= 400) return json({ error: `We couldn't load ${page.host} to preview it.` }, 502);
      html = got.html;
    }
    return new Response(previewHtml(html, page.toString(), (body.fixes ?? []).slice(0, 10)), { headers: { "content-type": "text/html; charset=utf-8" } });
  }

  const demo = url.pathname.match(/^\/demo\/([a-z0-9_-]+)\/?$/);
  if (demo && req.method === "GET") {
    const [{ renderDemoSite }, { DEMO_SITE_KEY }] = await Promise.all([import("../../src/apply/apply.js"), import("../../src/sites/sites.js")]);
    const html = renderDemoSite(demo[1]!, `/s/${DEMO_SITE_KEY}.js`);
    return html ? new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }) : json({ error: "not found" }, 404);
  }

  // Weekly checks: the hourly scheduled function (netlify/functions/weekly-checks.mts) calls this.
  // Only watches that are due start, at most a few per call, so calling it again does nothing extra.
  if (url.pathname === "/api/monitor/run-due" && req.method === "POST") {
    const [{ claimDue }, store] = await Promise.all([import("../../src/pipeline/watch.js"), import("../../src/pipeline/audit-store.js")]);
    const due = await claimDue();
    // Fix journeys: look again for changes not yet confirmed, and re-check the ones Google has picked up.
    const journey = await import("../../src/pipeline/journey.js");
    const ready = await journey.advanceJourneys(await journey.stringCheckers()).catch((err) => {
      console.error("[journey] couldn't advance:", err instanceof Error ? err.message : err);
      return [];
    });
    for (const j of ready) {
      void runOnboarding({ business: j.business_name, website: j.website, profile: j.profile, grid: j.grid, mode: "fast", fresh: true, onBatch: (b) => store.saveBatch(b) })
        .then((d) => copyAfterCheck(d, j.website))
        .catch((err) =>
        console.error(`[journey] ${j.business_id} re-check failed:`, err instanceof Error ? err.message : err),
      );
    }
    for (const w of due) {
      void runOnboarding({ business: w.business_name, website: w.website, profile: w.profile, grid: w.grid, mode: "fast", fresh: true, onBatch: (b) => store.saveBatch(b) })
        .then((d) => copyAfterCheck(d, w.website))
        .catch((err) =>
        console.error(`[weekly] ${w.business_id} failed:`, err instanceof Error ? err.message : err),
      );
    }
    return json({ started: due.map((w) => w.business_id), rechecked: ready.map((j) => j.business_id) });
  }

  // The fix journey: we copy the site, spot the owner's change, see Google pick it up, then re-check.
  const jr = url.pathname.match(/^\/api\/journey\/([a-z0-9_-]+)(?:\/(start|scan|ignore))?$/);
  if (jr) {
    const id = jr[1]!;
    const journey = await import("../../src/pipeline/journey.js");
    const view = (j: Awaited<ReturnType<typeof journey.getJourney>>) => json({ journey: j && { ...j, pages: j.pages.map((p) => ({ url: p.url })) }, step: journey.currentStep(j), recheck_at: j ? journey.recheckAt(j) : null });
    if (req.method === "GET" && !jr[2]) return view(await journey.getJourney(id));
    if (req.method === "POST" && jr[2] === "start") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const name = typeof body.business_name === "string" ? body.business_name.trim().slice(0, 120) : "";
      const website = typeof body.website === "string" && /^https?:\/\/\S+$/.test(body.website) ? body.website : undefined;
      if (!name || !website) return json({ error: "We need the business's website to watch it." }, 400);
      const was = await journey.getJourney(id);
      if (was) return view(was);
      const j = await journey.recopyAfterCheck({ business_id: id, business_name: name, website, profile: isProfileId(body.profile) ? body.profile : undefined, grid: parseGrid(body.grid) }, await journey.stringCheckers());
      return j ? view(j) : json({ error: "We couldn’t read your homepage to start watching. Try again, or run a live re-check below." }, 502);
    }
    if (req.method === "POST" && (jr[2] === "scan" || jr[2] === "ignore")) {
      const j = await journey.getJourney(id);
      if (!j) return json({ error: "We haven't copied this site yet." }, 400);
      if (jr[2] === "ignore") return view(await journey.putJourney(journey.ignoreChange(j)));
      const scanned = await journey.scanJourney(j, await journey.stringCheckers());
      if (scanned === j) return json({ error: "We couldn’t finish checking your website. Try again in a moment." }, 502);
      return view(await journey.putJourney(scanned));
    }
  }

  // Monitoring: history and alerts from a business's saved checks, and the weekly schedule.
  const monitor = url.pathname.match(/^\/api\/monitor\/([a-z0-9_-]+)(\/watch)?$/);
  if (monitor) {
    const id = monitor[1]!;
    const watch = await import("../../src/pipeline/watch.js");
    if (monitor[2] && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { weekly?: boolean; day?: number; hour?: number; business_name?: string; website?: string };
      const w = await watch.setWatch(id, {
        weekly: typeof body.weekly === "boolean" ? body.weekly : undefined,
        day: body.day,
        hour: body.hour,
        business_name: body.business_name?.slice(0, 120),
        website: typeof body.website === "string" && /^https?:\/\//.test(body.website) ? body.website : undefined,
      });
      return w ? json(w) : json({ error: "Run a check for this business first." }, 400);
    }
    if (!monitor[2] && req.method === "GET") {
      const [store, m] = await Promise.all([import("../../src/pipeline/audit-store.js"), import("../../src/pipeline/monitor.js")]);
      let summaries: Awaited<ReturnType<typeof store.listBatches>> = [];
      try {
        summaries = (await store.listBatches()).filter((b) => b.business_id === id).slice(-12);
      } catch {
        // No audit store (local dev): no history yet.
      }
      const saved = (await Promise.all(summaries.map((b) => store.getBatch(b.key)))).filter((b): b is NonNullable<typeof b> => !!b);
      // Only checks that asked the same questions as the latest are compared (the agent may have written new ones).
      const batches = m.comparableChecks(saved);
      // Alerts compare the two latest checks that asked AI fresh (replays of the cache aren't news).
      const pair = m.latestPair(batches);
      const [prev, last] = pair ?? [undefined, undefined];
      const w = await watch.getWatch(id);
      return json({
        points: batches.map(m.historyPoint),
        alerts: last && prev ? m.alertsBetween(prev, last, last.business_name) : [],
        compared: last && prev ? { from: prev.created_at, to: last.created_at } : null,
        watching: w?.weekly ?? false,
        schedule: { day: w?.day ?? watch.DEFAULT_DAY, hour: w?.hour ?? watch.DEFAULT_HOUR, last_run: w?.last_run ?? null },
        next_check: w?.weekly ? w.next_run : watch.nextRunAt(w?.day ?? watch.DEFAULT_DAY, w?.hour ?? watch.DEFAULT_HOUR).toISOString(),
      });
    }
  }

  // Confirm your facts: the owner confirms (or corrects) the pre-filled facts, we
  // save them and ask AI the fact questions right away.
  const factsRoute = url.pathname.match(/^\/api\/facts\/([a-z0-9_-]+)$/);
  if (factsRoute && req.method === "POST") {
    const id = factsRoute[1]!;
    const body = (await req.json().catch(() => ({}))) as { draft?: FactSheetDraft; facts?: Record<string, unknown> };
    if (!body.draft || body.draft.business_id !== id || body.draft.type !== "restaurant_bar") return json({ error: "Missing the facts to confirm." }, 400);
    const [{ confirmFactSheet }, store, live, twob, { summarizeAccuracy }, { loadArea }] = await Promise.all([
      import("../../src/accuracy/factsheet.js"),
      import("../../src/accuracy/facts-store.js"),
      import("../../src/pipeline/facts-live.js"),
      import("../../src/pipeline/twob.js"),
      import("../../src/accuracy/score.js"),
      import("../../src/pipeline/run.js"),
    ]);
    let sheet;
    try {
      sheet = confirmFactSheet(body.draft, (body.facts ?? {}) as never);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message.replace("Fact sheet incomplete; owner must fill:", "Please fill in:") : String(err) }, 400);
    }
    await store.saveConfirmedFacts(id, { draft: body.draft, sheet });
    const engine = pickEngines("fast")[0];
    const results = engine
      ? await live.checkFacts({ facts: { draft: body.draft, sheet, unverified: new Set() }, engine, area: await loadArea(), onResult: () => undefined }).catch(() => [])
      : [];
    const report = summarizeAccuracy(results);
    const accuracy = report.measured > 0 ? twob.accuracyView(report) : undefined;
    return json({
      facts: twob.factViews(body.draft, sheet),
      accuracy,
      fixes: twob.confirmedHomepageFixes(sheet, accuracy),
      checked: results.filter((r) => !r.skipped).length,
    });
  }

  // Billing (Whop). Kept at the edge: these three routes and the 402 on publish above.
  if (url.pathname === "/api/whop/webhook" && req.method === "POST") {
    const [whop, plans] = await Promise.all([import("../../src/billing/whop.js"), import("../../src/billing/plans.js")]);
    try {
      const paid = whop.readWebhook(await req.text(), req.headers); // raw body: the signature covers these exact bytes
      if (!paid) return json({ ok: true, ignored: true });
      const plan = await plans.putPlan(plans.grantFromPayment(await plans.getPlan(paid.business_id), paid));
      console.log(`[whop] ${paid.business_id} paid (${paid.payment_id}); pro until ${plan.pro_until}`);
      return json({ ok: true });
    } catch (err) {
      if (err instanceof whop.BillingError) return json({ error: err.message }, err.status);
      throw err;
    }
  }

  if (url.pathname === "/api/billing/checkout" && req.method === "POST") {
    const whop = await import("../../src/billing/whop.js");
    const body = (await req.json().catch(() => ({}))) as { business_id?: string; business_name?: string; return_to?: string };
    if (!body.business_id || !/^[a-z0-9_-]+$/.test(body.business_id)) return json({ error: "Missing business" }, 400);
    // Only send owners back to our own pages.
    const back = new URL(body.return_to?.startsWith("/") ? body.return_to : "/", url.origin);
    back.searchParams.set("pro", body.business_id);
    try {
      return json(await whop.createCheckout({ business_id: body.business_id, business_name: body.business_name?.slice(0, 120) ?? body.business_id, return_url: back.toString() }));
    } catch (err) {
      if (err instanceof whop.BillingError) return json({ error: err.message }, err.status);
      console.error("[whop] checkout failed", err);
      return json({ error: "Couldn't start the checkout right now." }, 502);
    }
  }

  const billing = url.pathname.match(/^\/api\/billing\/([a-z0-9_-]+)$/);
  if (billing && req.method === "GET") {
    const [whop, plans] = await Promise.all([import("../../src/billing/whop.js"), import("../../src/billing/plans.js")]);
    const plan = await plans.getPlan(billing[1]!);
    return json({ billing: whop.billingEnabled(), pro: plans.isPro(plan), pro_until: plan.pro_until, price: whop.proPrice() });
  }

  const simulationJob = url.pathname.match(/^\/api\/simulate\/([a-f0-9-]+)$/);
  if (simulationJob && req.method === "GET") {
    const job = simulationJobs.get(simulationJob[1]!);
    if (!job || job.expires <= Date.now()) return json({ error: "Simulation results expired or the server restarted. Try the change again." }, 404);
    return json(job);
  }

  if (url.pathname === "/api/simulate" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { report?: unknown; text?: unknown };
    const report = String(body.report ?? "");
    const text = String(body.text ?? "");
    const now = Date.now();
    for (const [id, job] of simulationJobs) if (job.expires <= now) simulationJobs.delete(id);
    if ([...simulationJobs.values()].filter(job => job.status === "running").length >= 8) {
      return json({ error: "The simulator is busy. Try again in a moment." }, 429);
    }
    const id = crypto.randomUUID();
    const expires = now + SIMULATION_JOB_TTL_MS;
    simulationJobs.set(id, { status: "running", expires });
    void testChange({ report, text }).then(
      result => simulationJobs.set(id, { status: "done", result, expires }),
      err => {
        if (!(err instanceof TestChangeError)) console.error("simulate failed", err);
        simulationJobs.set(id, { status: "error", error: err instanceof TestChangeError ? err.message : "Couldn't test that change right now.", expires });
      },
    );
    return json({ job_id: id }, 202);
  }

  return json({ error: "not found" }, 404);
};

onShutdown(() => {
  for (const socket of getWebSockets()) socket.close(1012, "Server restarting");
});

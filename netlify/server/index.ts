/**
 * Netlify Server entry (long-running Node.js process). Handles every path the
 * static site (web/dist) doesn't claim.
 *
 *   GET  /api/health                     -> { ok, engines }
 *   GET  /api/sample                     -> sample DashboardData (made-up business)
 *   POST /api/runs { business, website?, mode? } -> { run_id, sample }
 *   GET  /api/runs/:id                   -> { status, result?, error? }
 *   GET  /api/runs/:id/events (WS)       -> ProgressEvent stream, replaying past events first
 *   GET  /api/runs/:id/events (no WS)    -> ProgressEvent[] so far (polling fallback)
 *   GET  /api/plan/:business_id          -> { available, plan? } saved action plan (cache/plans)
 *   POST /api/plan { business_id }       -> { run_id } live fix tournament; stream via /api/runs/:id/events
 *   POST /api/simulate                   -> 501 until "test your own change" is connected
 *
 * Without engine keys, a run replays the sample dashboard with a paced feed,
 * flagged `sample: true`, so the stage demo never depends on a live call.
 * Runs live in memory. Upstream uses stickySessions to keep a client on the
 * instance that holds its run; that is Pro-only, so this fork leaves it off.
 */
import { getWebSockets, onShutdown, upgradeWebSocket, type Config, type WebSocket } from "@netlify/server";
import { sampleDashboard } from "../../src/fixtures/sample-dashboard.js";
import type { DashboardData } from "../../src/pipeline/dashboard.js";
import { pickEngines, runOnboarding } from "../../src/pipeline/run.js";
import type { Plan } from "../../src/plan/plan.js";
import { loadPrompts } from "../../src/shared/prompts.js";
import type { ProgressEvent } from "../../src/shared/types.js";

export const config: Config = {
  region: "cmh", // US region; the other option is "fra"
  // stickySessions needs Netlify Pro; this fork deploys on Free, so a run's
  // WebSocket can miss its instance on a cold start (see the polling fallback).
  // Curated demo caches, so CACHE_ONLY=1 runs need no live calls on stage.
  // Only the flat cache layout (cache/<namespace>/<hash>.json, plus saved plans).
  // Bisecting showed that shipping cache/real's new sub-folders (the 2a/2b
  // handoff data) keeps Netlify Server from starting: "no handler exported
  // within 10000ms". The plan bundles the few handoff files it needs instead.
  // Only the flat cache layout (cache/<namespace>/<hash>.json, plus saved plans);
  // the 2a/2b handoff sub-folders stay out and the plan bundles what it reads.
  includedFiles: ["../../cache/*/*.json"],
};

interface Run {
  status: "running" | "done" | "error";
  sample: boolean;
  events: ProgressEvent[];
  sockets: Set<WebSocket>;
  result?: DashboardData | Plan;
  error?: string;
}
const runs = new Map<string, Run>();

function emit(runId: string, step: ProgressEvent["step"], message: string, data?: unknown) {
  const run = runs.get(runId);
  if (!run) return;
  const event: ProgressEvent = { run_id: runId, step, message, at: new Date().toISOString(), data };
  run.events.push(event);
  for (const s of run.sockets) s.send(JSON.stringify(event));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The sample run: the same steps a live run streams, paced for the screen. */
async function replaySample(runId: string): Promise<DashboardData> {
  const data = sampleDashboard(await loadPrompts());
  const say = async (step: ProgressEvent["step"], message: string, ms = 700, extra?: unknown) => {
    emit(runId, step, message, extra);
    await sleep(ms);
  };
  await say("scrape", `Looking up ${data.business.name} near ${data.area}… (sample data)`);
  await say("scrape", `Found ${data.business.name} at ${data.business.address}, rated ${data.business.rating}`);
  await say("scrape", `${data.ladder.length - 1} places nearby compete for the same customers`);
  await say("scrape", "Read your website (1,240 words)");
  await say("audit", `Asking Google AI Mode and ChatGPT ${data.visibility.rows.total} questions customers ask…`, 500, { total: Math.min(8, data.answers.length) });
  for (const a of data.answers.slice(0, 8)) {
    const others = a.named.filter((n) => n !== data.business.name).length;
    await say("audit", `${a.engine === "chatgpt" ? "ChatGPT" : "Google AI Mode"}: “${a.prompt}” → ${a.named_target ? "named you" : `named ${others} other places, not you`}`, 450, {
      named_target: a.named_target,
    });
  }
  await say("audit", data.visibility.headline_text);
  await say("accuracy", `Checking ${data.accuracy?.measured ?? 8} facts AI tells customers about you…`);
  await say("simulate", `Testing ${data.fixes?.length ?? 3} fixes in the simulator…`, 900);
  emit(runId, "done", "Your results are ready");
  return data;
}

async function startRun(runId: string, body: { business: string; website?: string; mode?: "fast" | "full" }) {
  const run = runs.get(runId)!;
  try {
    run.result = run.sample
      ? await replaySample(runId)
      : await runOnboarding({ ...body, emit: (step, message, data) => emit(runId, step, message, data) });
    run.status = "done";
  } catch (err) {
    run.status = "error";
    run.error = err instanceof Error ? err.message : String(err);
    emit(runId, "error", "Something went wrong while checking. Try again, or use the sample.", { error: run.error });
  }
}

async function startPlan(runId: string, businessId: string) {
  const run = runs.get(runId)!;
  try {
    const { buildPlan } = await import("../../src/plan/plan.js");
    run.result = await buildPlan(businessId, (message, progress) => emit(runId, "simulate", message, progress));
    run.status = "done";
    emit(runId, "done", "Your plan is ready");
  } catch (err) {
    run.status = "error";
    run.error = err instanceof Error ? err.message : String(err);
    emit(runId, "error", "The simulator couldn't finish. Try again.", { error: run.error });
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname === "/api/health") return json({ ok: true, engines: pickEngines("full") });

  if (url.pathname === "/api/sample") return json(sampleDashboard(await loadPrompts()));

  if (url.pathname === "/api/runs" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { business?: string; website?: string; mode?: "fast" | "full"; sample?: boolean };
    const business = body.business?.trim();
    if (!business) return json({ error: "business is required" }, 400);
    const runId = crypto.randomUUID();
    const sample = body.sample === true || pickEngines("fast").length === 0;
    runs.set(runId, { status: "running", sample, events: [], sockets: new Set() });
    void startRun(runId, { business, website: body.website, mode: body.mode === "full" ? "full" : "fast" });
    return json({ run_id: runId, sample }, 202);
  }

  const one = url.pathname.match(/^\/api\/runs\/([\w-]+)$/);
  if (one) {
    const run = runs.get(one[1]!);
    if (!run) return json({ error: "unknown run" }, 404);
    return json({ status: run.status, sample: run.sample, result: run.result, error: run.error });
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

  const planFor = url.pathname.match(/^\/api\/plan\/([\w-]+)$/);
  if (planFor && req.method === "GET") {
    const id = planFor[1]!;
    const { cachedPlan, canPlan } = await import("../../src/plan/plan.js");
    return json({ available: canPlan(id), plan: await cachedPlan(id) });
  }

  if (url.pathname === "/api/plan" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { business_id?: string };
    const id = body.business_id?.trim() ?? "";
    const { canPlan } = await import("../../src/plan/plan.js");
    if (!canPlan(id)) return json({ error: "No frozen sources for this business yet" }, 404);
    const runId = crypto.randomUUID();
    runs.set(runId, { status: "running", sample: false, events: [], sockets: new Set() });
    void startPlan(runId, id);
    return json({ run_id: runId }, 202);
  }

  if (url.pathname === "/api/simulate" && req.method === "POST") {
    return json({ error: "The simulator isn't connected yet (workstream 2a)." }, 501);
  }

  return json({ error: "not found" }, 404);
};

onShutdown(() => {
  for (const socket of getWebSockets()) socket.close(1012, "Server restarting");
});

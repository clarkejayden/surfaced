/**
 * Netlify Server entry (long-running Node.js process). Handles every path the
 * static site doesn't claim.
 *
 *   GET  /api/health                 -> { ok: true }
 *   POST /api/runs  { business }     -> { run_id }   starts an onboarding run
 *   GET  /api/runs/:id/events (WS)   -> ProgressEvent stream, replaying past events first
 *
 * Runs live in memory, so stickySessions keeps a client on the instance that
 * holds its run. The run itself is a placeholder until the pipeline lands.
 */
import { getWebSockets, onShutdown, upgradeWebSocket, type Config, type WebSocket } from "@netlify/server";
import type { ProgressEvent } from "../../src/shared/types.js";

export const config: Config = {
  region: "cmh", // US region; the other option is "fra"
  stickySessions: true,
};

interface Run {
  events: ProgressEvent[];
  sockets: Set<WebSocket>;
}
const runs = new Map<string, Run>();

function emit(runId: string, step: ProgressEvent["step"], message: string, data?: unknown) {
  const run = runs.get(runId);
  if (!run) return;
  const event: ProgressEvent = { run_id: runId, step, message, at: new Date().toISOString(), data };
  run.events.push(event);
  for (const s of run.sockets) s.send(JSON.stringify(event));
}

/** Placeholder run so the dashboard can be built against real streaming now. */
async function startRun(runId: string, business: string) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    emit(runId, "scrape", `Reading ${business}'s website and listings…`);
    await sleep(500);
    emit(runId, "audit", "Asking Google AI Mode and ChatGPT… (pipeline not connected yet)");
    await sleep(500);
    emit(runId, "done", "Placeholder run finished");
  } catch (err) {
    emit(runId, "error", err instanceof Error ? err.message : String(err));
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname === "/api/health") return json({ ok: true });

  if (url.pathname === "/api/runs" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { business?: string };
    if (!body.business) return json({ error: "business is required" }, 400);
    const runId = crypto.randomUUID();
    runs.set(runId, { events: [], sockets: new Set() });
    void startRun(runId, body.business);
    return json({ run_id: runId }, 202);
  }

  const events = url.pathname.match(/^\/api\/runs\/([\w-]+)\/events$/);
  if (events) {
    const run = runs.get(events[1]!);
    if (!run) return json({ error: "unknown run" }, 404);
    if (req.headers.get("upgrade") !== "websocket") return json(run.events); // polling fallback
    const { socket, response } = upgradeWebSocket(req);
    socket.addEventListener("open", () => {
      for (const e of run.events) socket.send(JSON.stringify(e));
      run.sockets.add(socket);
    });
    socket.addEventListener("close", () => run.sockets.delete(socket));
    return response;
  }

  return json({ error: "not found" }, 404);
};

onShutdown(() => {
  for (const socket of getWebSockets()) socket.close(1012, "Server restarting");
});

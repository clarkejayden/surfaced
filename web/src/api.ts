import type { DashboardData } from "../../src/pipeline/dashboard.js";
import type { Plan } from "../../src/plan/plan.js";
import type { ProgressEvent } from "../../src/shared/types.js";

export async function getSample(): Promise<DashboardData> {
  const r = await fetch("/api/sample");
  if (!r.ok) throw new Error(`Sample failed: HTTP ${r.status}`);
  return r.json();
}

/** A saved real report, published as a static file in web/public/reports/<id>.json. */
export async function getReport(id: string): Promise<DashboardData> {
  if (!/^[a-z0-9_-]+$/.test(id)) throw new Error("Unknown report");
  const r = await fetch(`/reports/${id}.json`);
  // A missing file can come back as the app's own page with a 200, so check it's JSON.
  if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(`There's no saved report called “${id}”.`);
  return r.json();
}

export async function startRun(business: string, opts: { website?: string; sample?: boolean; mode?: "fast" | "full"; fresh?: boolean } = {}) {
  const r = await fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ business, ...opts }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body as { run_id: string; sample: boolean };
}

/**
 * Stream a run's progress: WebSocket on Netlify, polling elsewhere. Resolves
 * with the dashboard once the run is done.
 */
export function followRun<T = DashboardData>(runId: string, onEvent: (e: ProgressEvent) => void): Promise<T> {
  let seen = 0;
  const handle = (e: ProgressEvent) => {
    seen++;
    onEvent(e);
  };
  const finish = async (): Promise<T> => {
    for (;;) {
      const r = await (await fetch(`/api/runs/${runId}`)).json();
      if (r.status === "done") return r.result;
      if (r.status === "error") throw new Error(r.error ?? "Run failed");
      await new Promise((res) => setTimeout(res, 600));
    }
  };

  return new Promise((resolve, reject) => {
    let polling = false;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        for (;;) {
          const events = (await (await fetch(`/api/runs/${runId}/events`)).json()) as ProgressEvent[];
          for (const e of events.slice(seen)) handle(e);
          const last = events[events.length - 1];
          if (last && (last.step === "done" || last.step === "error")) break;
          await new Promise((res) => setTimeout(res, 500));
        }
        resolve(await finish());
      } catch (err) {
        reject(err);
      }
    };
    try {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/runs/${runId}/events`);
      let opened = false;
      ws.onopen = () => (opened = true);
      ws.onmessage = (m) => {
        const e = JSON.parse(m.data) as ProgressEvent;
        handle(e);
        if (e.step === "done" || e.step === "error") {
          ws.close();
          finish().then(resolve, reject);
        }
      };
      ws.onerror = () => {
        if (!opened) void poll();
      };
      ws.onclose = () => {
        if (!opened) void poll();
      };
    } catch {
      void poll();
    }
  });
}

export interface ChangeResult {
  before: { count: number; of: number };
  after: { count: number; of: number };
  lift_points: number | null;
  questions: number;
  orders: number;
  failed: number;
  note: string;
}

/** Ask the simulator what an owner's change would do. Takes about a minute on a fresh change. */
export async function simulateChange(report: string, text: string): Promise<{ ok: true; result: ChangeResult } | { ok: false; message: string }> {
  try {
    const r = await fetch("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ report, text }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, message: body.error ?? `Couldn't test that change (HTTP ${r.status}).` };
    return { ok: true, result: body as ChangeResult };
  } catch {
    return { ok: false, message: "Couldn't reach the server." };
  }
}

/**
 * The action plan for a business: computed at build time (scripts/build-plan.ts)
 * and served as a static file. `available` is for live runs (POST /api/plan),
 * which the deployed server doesn't offer yet.
 */
export async function getPlan(businessId: string): Promise<{ available: boolean; plan?: Plan }> {
  if (!/^[a-z0-9_-]+$/.test(businessId)) return { available: false };
  const r = await fetch(`/plans/${businessId}.json`);
  const isJson = r.headers.get("content-type")?.includes("json");
  return { available: false, plan: r.ok && isJson ? ((await r.json()) as Plan) : undefined };
}

/** Run the fix tournament live; follow it with followRun<Plan>(run_id, …). */
export async function startPlan(businessId: string): Promise<{ run_id: string }> {
  const r = await fetch("/api/plan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ business_id: businessId }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body;
}

export interface AppliedFix {
  fix_id: string;
  title: string;
  text: string;
  applied_at: string;
}

/** Whether we host this business's site (so Apply can publish), and what's live on it. */
export async function getApplied(businessId: string): Promise<{ can_publish: boolean; applied: AppliedFix[]; page: string }> {
  const r = await fetch(`/api/apply/${encodeURIComponent(businessId)}`);
  if (!r.ok) return { can_publish: false, applied: [], page: "" };
  return r.json();
}

/** Publish one fix to a site we host. The owner must have confirmed its facts. */
export async function publishFix(businessId: string, fix: { fix_id: string; title: string; text: string; confirmed: boolean }): Promise<{ ok: true; page: string } | { ok: false; error: string }> {
  const r = await fetch(`/api/apply/${encodeURIComponent(businessId)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fix) });
  const body = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, page: body.page } : { ok: false, error: body.error ?? `HTTP ${r.status}` };
}

export async function undoFix(businessId: string, fixId: string): Promise<void> {
  await fetch(`/api/apply/${encodeURIComponent(businessId)}/${encodeURIComponent(fixId)}`, { method: "DELETE" });
}

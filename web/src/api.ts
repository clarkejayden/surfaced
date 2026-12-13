import type { CustomGrid, ProfileId } from "../../src/pipeline/profiles.js";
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

export type JourneyStep = "change" | "google" | "recheck" | "done";
type JourneyData = import("../../src/pipeline/journey.js").Journey;
export interface JourneyView {
  /** The journey, with its site copy reduced to the pages we watch. */
  journey: (Omit<JourneyData, "pages"> & { pages: Array<{ url: string }> }) | null;
  step: JourneyStep;
  recheck_at: string | null;
}

async function journeyCall(path: string, init?: RequestInit): Promise<JourneyView> {
  const r = await fetch(`/api/journey/${path}`, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const fallback = r.status === 504 ? "Website monitoring took too long. Try again in a moment." : `HTTP ${r.status}`;
    throw new Error((body as { error?: string } | null)?.error ?? fallback);
  }
  return body as JourneyView;
}
const post = (body?: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

/** The business's fix journey: the change we spotted on their site, and how far it's got. */
export const getJourney = (id: string) => journeyCall(encodeURIComponent(id));
/** Start watching the site (reports from before journeys): we copy it now. */
export const startWatching = (id: string, body: Record<string, unknown>) => journeyCall(`${encodeURIComponent(id)}/start`, post(body));
/** Read the site again now, and look for the change in Google. */
export const scanNow = (id: string) => journeyCall(`${encodeURIComponent(id)}/scan`, post());
/** "That's not my change." */
export const notMyChange = (id: string) => journeyCall(`${encodeURIComponent(id)}/ignore`, post());

/** Answer the question a run is waiting on (asked inside the check). */
export async function answerQuestion(runId: string, questionId: string, value: string): Promise<void> {
  const r = await fetch(`/api/runs/${runId}/answer`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question_id: questionId, value }),
  });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
}

export async function startRun(business: string, opts: { website?: string; sample?: boolean; mode?: "fast" | "full"; fresh?: boolean; profile?: ProfileId; grid?: CustomGrid } = {}) {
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
    // Older deployments return the result directly.
    if (typeof body.job_id !== "string") return { ok: true, result: body as ChangeResult };
    const end = Date.now() + 5 * 60_000;
    while (Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, 1200));
      const status = await fetch(`/api/simulate/${encodeURIComponent(body.job_id)}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      const job = await status.json().catch(() => ({}));
      if (!status.ok || job.status === "error") return { ok: false, message: job.error ?? "Couldn’t check the simulation. Try again." };
      if (job.status === "done") return { ok: true, result: job.result as ChangeResult };
    }
    return { ok: false, message: "The simulation is taking longer than expected. Try the same change again in a moment." };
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

/** A site with the Surfaced snippet (src/sites/sites.ts), as the dashboard sees it. */
export interface SiteInfo {
  site_key: string;
  business_id: string;
  installed_on?: string;
  last_seen?: string;
  published: Array<{ id: string; title: string; text: string; published_at: string }>;
  snippet_src: string;
}

/** Our demo restaurant's site: open, and already installed on /demo/harbor_test_kitchen. */
export const DEMO_SITE = { business_id: "harbor_test_kitchen", site_key: "demo-harbor-test-kitchen", page: "/demo/harbor_test_kitchen" };

/** The owner's install for this business in this browser: the public site key and the secret owner token. */
export function savedSite(businessId: string): { site_key: string; owner_token?: string } | null {
  if (businessId === DEMO_SITE.business_id) return { site_key: DEMO_SITE.site_key };
  try {
    return JSON.parse(localStorage.getItem(`surfaced:site:${businessId}`) ?? "null");
  } catch {
    return null;
  }
}

export async function installSite(businessId: string, businessName: string): Promise<SiteInfo> {
  const r = await fetch("/api/sites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ business_id: businessId, business_name: businessName }) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  localStorage.setItem(`surfaced:site:${businessId}`, JSON.stringify({ site_key: body.site_key, owner_token: body.owner_token }));
  return body;
}

export async function getSite(siteKey: string): Promise<SiteInfo | null> {
  const r = await fetch(`/api/sites/${encodeURIComponent(siteKey)}`);
  return r.ok ? r.json() : null;
}

export async function publishToSite(
  site: { site_key: string; owner_token?: string },
  fix: { fix_id: string; title: string; text: string; confirmed: boolean },
): Promise<{ ok: true; site: SiteInfo } | { ok: false; error: string; upgrade?: boolean }> {
  const r = await fetch(`/api/sites/${encodeURIComponent(site.site_key)}/publish`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(site.owner_token ? { "x-surfaced-token": site.owner_token } : {}) },
    body: JSON.stringify(fix),
  });
  const body = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, site: body } : { ok: false, error: body.error ?? `HTTP ${r.status}`, upgrade: r.status === 402 };
}

/** Ascend, the paid tier (paid through Whop): is it on for this business, and what does it cost. */
export interface Billing {
  billing: boolean;
  pro: boolean;
  pro_until: string | null;
  price: number;
}

export async function getBilling(businessId: string): Promise<Billing | null> {
  const r = await fetch(`/api/billing/${encodeURIComponent(businessId)}`);
  return r.ok ? r.json() : null;
}

/** Start the Whop checkout for Ascend; the owner comes back to this page with ?pro=<business>. */
export async function startCheckout(businessId: string, businessName: string): Promise<void> {
  const r = await fetch("/api/billing/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ business_id: businessId, business_name: businessName, return_to: location.pathname + location.search }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.purchase_url) throw new Error(body.error ?? "Couldn't open the checkout.");
  location.assign(body.purchase_url);
}

export async function unpublishFromSite(site: { site_key: string; owner_token?: string }, fixId: string): Promise<void> {
  await fetch(`/api/sites/${encodeURIComponent(site.site_key)}/publish/${encodeURIComponent(fixId)}`, {
    method: "DELETE",
    headers: site.owner_token ? { "x-surfaced-token": site.owner_token } : {},
  });
}

/** The real page, rendered via String, with these fixes applied by the snippet's own code. */
export async function previewPage(url: string, fixes: Array<{ id: string; title: string; text: string }>): Promise<{ ok: true; html: string } | { ok: false; error: string }> {
  const r = await fetch("/api/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, fixes }) });
  if (!r.ok) return { ok: false, error: ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}` };
  return { ok: true, html: await r.text() };
}

/** History and alerts from a business's saved checks (src/pipeline/monitor.ts). */
export interface MonitorInfo {
  points: Array<{ key: string; created_at: string; mode: "fast" | "full"; questions: number; named: number; rate: number | null; replayed?: boolean }>;
  alerts: Array<{ kind: string; good: boolean; text: string; at: string }>;
  compared: { from: string; to: string } | null;
  watching: boolean;
  /** New York time: 0 = Sunday … 6 = Saturday, and the hour. */
  schedule: { day: number; hour: number; last_run: string | null };
  next_check: string;
}

export async function getMonitor(businessId: string): Promise<MonitorInfo | null> {
  const r = await fetch(`/api/monitor/${encodeURIComponent(businessId)}`);
  return r.ok ? r.json() : null;
}

/** Change the weekly schedule (on/off, day, hour New York time). */
export async function setWatching(
  businessId: string,
  change: { weekly?: boolean; day?: number; hour?: number; business_name?: string; website?: string },
): Promise<void> {
  await fetch(`/api/monitor/${encodeURIComponent(businessId)}/watch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
}

/**
 * Weekly checks. Every business gets one automatically after its first live
 * check (default: Fridays 9am New York time); the owner can move it or turn it
 * off. An hourly Netlify scheduled function (netlify/functions/weekly-checks.mts)
 * calls POST /api/monitor/run-due, which starts a fresh check for each watch
 * that is due and moves it to the next week. Each check is saved like any
 * other, so monitoring's history and alerts build up on their own.
 *
 * Guardrails, since every check spends String credits: at most MAX_WATCHES
 * businesses are watched, at most RUN_PER_HOUR checks start per call, and a
 * check only starts when it's due (calling run-due again does nothing extra).
 *
 * Netlify Blobs ("watch") on Netlify, memory locally.
 */

import type { CustomGrid, ProfileId } from "./profiles.js";

export const MAX_WATCHES = 50;
export const RUN_PER_HOUR = 5;
export const DEFAULT_DAY = 5; // Friday (0 = Sunday)
export const DEFAULT_HOUR = 9; // 9am New York time

export interface Watch {
  business_id: string;
  business_name: string;
  website?: string;
  /** Which kind of check to run (restaurant, experience, quad). Older watches have none: chosen by name. */
  profile?: ProfileId;
  /** The business's own questions and area, when the agent wrote them. */
  grid?: CustomGrid;
  weekly: boolean;
  /** 0 = Sunday … 6 = Saturday, New York time. */
  day: number;
  /** 0–23, New York time. */
  hour: number;
  next_run: string;
  last_run?: string;
  since: string;
}

/** The next time `day` at `hour` comes round in New York, after `from`. */
export function nextRunAt(day: number, hour: number, from = new Date()): Date {
  const ny = new Date(from.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const offset = from.getTime() - ny.getTime();
  const next = new Date(ny);
  next.setHours(hour, 0, 0, 0);
  next.setDate(ny.getDate() + ((day - ny.getDay() + 7) % 7));
  if (next <= ny) next.setDate(next.getDate() + 7);
  return new Date(next.getTime() + offset);
}

const memory = new Map<string, Watch>();

async function store() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const s = getStore({ name: "watch", consistency: "strong" });
    await s.list({ prefix: "__probe__" });
    return s;
  } catch {
    return null;
  }
}

export async function getWatch(businessId: string): Promise<Watch | null> {
  const s = await store();
  const w = s ? ((await s.get(businessId, { type: "json" })) as Partial<Watch> | null) : (memory.get(businessId) ?? null);
  // Watches saved before scheduling had only { weekly, since }.
  return w && w.business_id ? (w as Watch) : null;
}

async function put(w: Watch) {
  const s = await store();
  if (s) await s.setJSON(w.business_id, w);
  else memory.set(w.business_id, w);
}

export async function listWatches(): Promise<Watch[]> {
  const s = await store();
  if (!s) return [...memory.values()];
  const { blobs } = await s.list();
  const all = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }) as Promise<Watch | null>));
  return all.filter((w): w is Watch => !!w?.business_id);
}

/**
 * Change the schedule: on/off, day and hour. Turning a watch on for a business
 * not yet watched needs its name (and website, when known).
 */
export async function setWatch(
  businessId: string,
  change: { weekly?: boolean; day?: number; hour?: number; business_name?: string; website?: string; profile?: ProfileId; grid?: CustomGrid },
): Promise<Watch | null> {
  const was = await getWatch(businessId);
  const name = change.business_name ?? was?.business_name;
  if (!name) return null;
  const day = Number.isInteger(change.day) && change.day! >= 0 && change.day! <= 6 ? change.day! : (was?.day ?? DEFAULT_DAY);
  const hour = Number.isInteger(change.hour) && change.hour! >= 0 && change.hour! <= 23 ? change.hour! : (was?.hour ?? DEFAULT_HOUR);
  const w: Watch = {
    business_id: businessId,
    business_name: name,
    website: change.website ?? was?.website,
    profile: change.profile ?? was?.profile,
    grid: change.grid ?? was?.grid,
    weekly: change.weekly ?? was?.weekly ?? true,
    day,
    hour,
    next_run: nextRunAt(day, hour).toISOString(),
    last_run: was?.last_run,
    since: was?.since ?? new Date().toISOString(),
  };
  await put(w);
  return w;
}

/** After a business's first live check: watch it weekly by default (within the cap). */
export async function ensureWatch(businessId: string, businessName: string, website?: string, profile?: ProfileId, grid?: CustomGrid): Promise<Watch | null> {
  const was = await getWatch(businessId);
  // A business watched before the agent wrote its questions picks them up now.
  if (was) return grid && !was.grid ? setWatch(businessId, { grid }) : null;
  if ((await listWatches()).filter((w) => w.weekly).length >= MAX_WATCHES) return null;
  return setWatch(businessId, { weekly: true, business_name: businessName, website, profile, grid });
}

/** Watches due now, oldest first, up to RUN_PER_HOUR; each is moved to its next week before it runs. */
export async function claimDue(now = new Date()): Promise<Watch[]> {
  const due = (await listWatches())
    .filter((w) => w.weekly && new Date(w.next_run) <= now)
    .sort((a, b) => a.next_run.localeCompare(b.next_run))
    .slice(0, RUN_PER_HOUR);
  for (const w of due) await put({ ...w, last_run: now.toISOString(), next_run: nextRunAt(w.day, w.hour, now).toISOString() });
  return due;
}

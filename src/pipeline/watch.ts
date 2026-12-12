/**
 * Which businesses the owner asked us to watch weekly. Netlify Blobs ("watch")
 * on Netlify, memory locally. The weekly run itself is shown on the dashboard
 * (Fridays 9am New York time); for the demo it is not scheduled yet.
 */
const memory = new Map<string, Watch>();

export interface Watch {
  weekly: boolean;
  since: string;
}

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
  return s ? ((await s.get(businessId, { type: "json" })) as Watch | null) : (memory.get(businessId) ?? null);
}

export async function setWatch(businessId: string, weekly: boolean): Promise<Watch> {
  const w = { weekly, since: new Date().toISOString() };
  const s = await store();
  if (s) await s.setJSON(businessId, w);
  else memory.set(businessId, w);
  return w;
}

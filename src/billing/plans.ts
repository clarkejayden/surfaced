/**
 * Each business's plan: free (the audit) or pro (the agent publishes fixes for them).
 *
 * Pro is a flat monthly subscription bought through Whop (src/billing/whop.ts).
 * A payment.succeeded webhook arrives once per paid month, and grantFromPayment
 * turns it into "pro until <date>".
 *
 * Netlify Blobs ("billing") on Netlify, memory locally, the same as src/sites/sites.ts.
 */

export interface BusinessPlan {
  business_id: string;
  plan: "free" | "pro";
  /** Pro lasts until this time; a renewal payment pushes it forward. */
  pro_until: string | null;
  /** Whop payment ids already applied, so a resent webhook doesn't count twice. */
  payment_ids: string[];
  updated_at: string;
}

/** A Whop payment, reduced to what the plan needs. */
export interface PaidMonth {
  payment_id: string;
  business_id: string;
  paid_at: string;
}

/** One paid month (Whop billing_period for the Ascend plan). */
export const PRO_PERIOD_DAYS = 30;

export const freePlan = (business_id: string): BusinessPlan => ({ business_id, plan: "free", pro_until: null, payment_ids: [], updated_at: new Date(0).toISOString() });

export const isPro = (p: BusinessPlan | undefined, now = new Date()) => !!p?.pro_until && new Date(p.pro_until) > now;

/**
 * Apply one paid month to a business's plan and return the new plan.
 * Must be pure (no I/O, no Date.now()): the webhook route loads, calls this, saves.
 */
export function grantFromPayment(current: BusinessPlan, payment: PaidMonth): BusinessPlan {
  if (current.payment_ids.includes(payment.payment_id)) return current;
  const paidAt = new Date(payment.paid_at);
  const start = isPro(current, paidAt) ? new Date(current.pro_until!) : paidAt;
  return {
    ...current,
    plan: "pro",
    pro_until: new Date(start.getTime() + PRO_PERIOD_DAYS * 86_400_000).toISOString(),
    payment_ids: [...current.payment_ids, payment.payment_id],
    updated_at: payment.paid_at,
  };
}

const memory = new Map<string, BusinessPlan>();

async function blobs() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: "billing", consistency: "strong" });
    await store.list({ prefix: "__probe__" });
    return store;
  } catch {
    return null;
  }
}

export async function getPlan(business_id: string): Promise<BusinessPlan> {
  const s = await blobs();
  const saved = s ? ((await s.get(business_id, { type: "json" })) as BusinessPlan | null) : memory.get(business_id);
  return saved ?? freePlan(business_id);
}

export async function putPlan(plan: BusinessPlan): Promise<BusinessPlan> {
  const s = await blobs();
  if (s) await s.setJSON(plan.business_id, plan);
  else memory.set(plan.business_id, plan);
  return plan;
}

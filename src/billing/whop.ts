/**
 * Whop: how an owner pays for Ascend, the paid tier (Discover, the audit, is free). The rest of the app never imports this file;
 * it only asks src/billing/plans.ts whether a business is pro.
 *
 *   createCheckout  -> a Whop hosted checkout for the monthly Ascend plan, tagged with the business
 *   readWebhook     -> verify a Whop webhook against the raw body and return the paid month, if any
 *
 * Env: WHOP_API_KEY, WHOP_WEBHOOK_SECRET (ws_…), WHOP_ENVIRONMENT=sandbox|production,
 * WHOP_PRO_PRICE (USD/month, default 49). The SDK reads no env vars itself, so the
 * sandbox has to be chosen here: a sandbox key sent to production gets a 401.
 */
import { WhopClient, WhopEnvironment } from "@whop/sdk";
import { unwrapWebhook } from "@whop/sdk/helpers";
import { PRO_PERIOD_DAYS, type PaidMonth } from "./plans.js";

export class BillingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Billing is on only when a key is set; without one the app works as before (nothing gated). */
export const billingEnabled = () => !!process.env.WHOP_API_KEY;

const sandbox = () => process.env.WHOP_ENVIRONMENT !== "production";

let client: WhopClient | undefined;
function whop(): WhopClient {
  if (!process.env.WHOP_API_KEY) throw new BillingError("Payments aren't set up on this server.", 503);
  client ??= new WhopClient({
    token: process.env.WHOP_API_KEY,
    environment: sandbox() ? WhopEnvironment.Sandbox : WhopEnvironment.Production,
  });
  return client;
}

export const proPrice = () => Number(process.env.WHOP_PRO_PRICE) || 49;

const PRODUCT_TITLE = "Surfaced Ascend";
let productId: Promise<string> | undefined;

/**
 * Whop only makes a renewal (monthly) plan inside a product. Use WHOP_PRODUCT_ID if set,
 * else find our "Surfaced Ascend" product, else create it once. Cached per server process.
 */
function proProduct(): Promise<string> {
  if (process.env.WHOP_PRODUCT_ID) return Promise.resolve(process.env.WHOP_PRODUCT_ID);
  productId ??= (async () => {
    const w = whop();
    const account = await w.accounts.me();
    const page = await w.products.list({ account_id: account.id, query: PRODUCT_TITLE, first: 10 }).catch(() => undefined);
    const found = page?.data.find((p) => p.title === PRODUCT_TITLE);
    if (found) return found.id;
    const made = await w.products.create({ account_id: account.id, title: PRODUCT_TITLE, description: "AI visibility fixes and weekly AI checks for a local business." });
    return made.id;
  })().catch((err) => {
    productId = undefined; // try again next time
    throw err;
  });
  return productId;
}

/** A hosted checkout for one business's monthly Ascend plan. The owner pays on purchase_url. */
export async function createCheckout(opts: { business_id: string; business_name: string; return_url: string }): Promise<{ purchase_url: string }> {
  const price = proPrice();
  const product_id = await proProduct().catch((err: unknown) => {
    const e = err as { statusCode?: number; body?: unknown; message?: string };
    throw new BillingError(`Whop couldn't set up the Pro product (${e.statusCode ?? "no status"}): ${String(e.body ? JSON.stringify(e.body) : e.message).slice(0, 300)}`, 502);
  });
  const config = await whop()
    .checkoutConfigurations.create({
      variant: {
        product_id,
        title: PRODUCT_TITLE,
        description: `AI visibility fixes and weekly checks for ${opts.business_name}`,
        billing_type: "renewal",
        billing_period: PRO_PERIOD_DAYS,
        // No initial_price: on a renewal plan Whop charges it on top of the first period (2× on day one).
        initial_price: 0,
        renewal_price: price,
        currency: "usd",
      },
      // Whop copies checkout metadata onto the payment, so the webhook knows which business paid.
      metadata: { business_id: opts.business_id },
      redirect_url: opts.return_url,
    })
    .catch((err: unknown) => {
      // Say what Whop said (status + its message; never the key), so a bad key or scope shows up in the UI.
      const e = err as { statusCode?: number; body?: unknown; message?: string };
      const detail = typeof e.body === "string" ? e.body : e.body ? JSON.stringify(e.body) : e.message;
      throw new BillingError(`Whop refused the checkout (${e.statusCode ?? "no status"}): ${String(detail).slice(0, 300)}`, 502);
    });
  if (!config.purchase_url) throw new BillingError("Whop didn't return a checkout link.", 502);
  return { purchase_url: config.purchase_url };
}

interface WhopEvent {
  type?: string;
  action?: string;
  data?: { id?: string; metadata?: Record<string, unknown> | null; paid_at?: string | null; created_at?: string };
}

/**
 * Verify a webhook (raw body, before any JSON parsing) and return the paid month it
 * carries, or null for events we don't act on. Throws BillingError(400) on a bad signature.
 */
export function readWebhook(rawBody: string, headers: Headers): PaidMonth | null {
  let event: WhopEvent;
  try {
    event = unwrapWebhook<WhopEvent>(rawBody, { headers: Object.fromEntries(headers), key: process.env.WHOP_WEBHOOK_SECRET });
  } catch (err) {
    throw new BillingError(`Webhook not verified: ${err instanceof Error ? err.message : String(err)}`, 400);
  }
  if ((event.type ?? event.action) !== "payment.succeeded") return null;
  const business_id = event.data?.metadata?.business_id;
  if (!event.data?.id || typeof business_id !== "string") return null;
  return { payment_id: event.data.id, business_id, paid_at: event.data.paid_at ?? event.data.created_at ?? new Date().toISOString() };
}

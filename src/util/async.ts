/** Small async helpers shared by the pipeline: a concurrency limit and retries. */

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Run `fn` over `items` with at most `limit` in flight; results keep input order. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** Retry on network errors, 429 and 5xx, with exponential backoff (honours Retry-After). */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 800): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      const retryable = !(err instanceof HttpError) || err.status === 429 || err.status >= 500;
      if (!retryable || i === attempts - 1) break;
      const wait = err instanceof HttpError && err.retryAfterMs ? err.retryAfterMs : baseMs * 2 ** i;
      await sleep(Math.min(wait, 10_000));
    }
  }
  throw last;
}

/** fetch with a timeout, throwing HttpError on non-2xx. */
export async function fetchOk(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 60_000, ...rest } = init;
  const res = await fetch(url, { ...rest, signal: rest.signal ? AbortSignal.any([rest.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const ra = Number(res.headers.get("retry-after"));
    throw new HttpError(`${url} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`, res.status, ra > 0 ? ra * 1000 : undefined);
  }
  return res;
}

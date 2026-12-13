/**
 * "Connect your GitHub": each business connects its own account, so the Apply
 * agent works for any business, not one we hold a token for.
 *
 * Surfaced registers one GitHub OAuth App (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET,
 * callback https://<site>/api/connect/github/callback). The owner's browser holds
 * a random connection key (localStorage); the token GitHub gives us is stored
 * under that key, never sent to the browser, and only that key can use it.
 *
 * Netlify Blobs ("connections") on Netlify, memory locally, like src/billing/plans.ts.
 */

export interface Connection {
  provider: "github";
  token: string;
  login?: string;
  connected_at: string;
}

export const githubOAuthReady = () => !!(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim());

/** A connection key: random, long, and only letters, digits and dashes. */
export const validKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9-]{24,80}$/.test(k);

export function githubAuthorizeUrl(key: string, origin: string): string {
  const u = new URL("https://github.com/login/oauth/authorize");
  u.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID!.trim());
  u.searchParams.set("redirect_uri", `${origin}/api/connect/github/callback`);
  // repo: read the code and open pull requests (the agent never merges).
  u.searchParams.set("scope", "repo");
  u.searchParams.set("state", key);
  u.searchParams.set("allow_signup", "false");
  return u.toString();
}

export async function exchangeGitHubCode(code: string, origin: string): Promise<{ token: string; login?: string }> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID!.trim(), client_secret: process.env.GITHUB_CLIENT_SECRET!.trim(), code, redirect_uri: `${origin}/api/connect/github/callback` }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!body.access_token) throw new Error(body.error_description ?? `GitHub sign-in failed (${res.status})`);
  const me = await fetch("https://api.github.com/user", { headers: { authorization: `Bearer ${body.access_token}`, accept: "application/vnd.github+json", "user-agent": "surfaced-apply-agent" } })
    .then((r) => r.json() as Promise<{ login?: string }>)
    .catch(() => ({}) as { login?: string });
  return { token: body.access_token, login: me.login };
}

const memory = new Map<string, Connection>();

async function blobs() {
  try {
    const { getStore } = await import("@netlify/blobs");
    const store = getStore({ name: "connections", consistency: "strong" });
    await store.list({ prefix: "__probe__" });
    return store;
  } catch {
    return null;
  }
}

export async function getConnection(key: string): Promise<Connection | undefined> {
  if (!validKey(key)) return undefined;
  const s = await blobs();
  return (s ? ((await s.get(`github/${key}`, { type: "json" })) as Connection | null) : memory.get(key)) ?? undefined;
}

export async function putConnection(key: string, c: Connection): Promise<void> {
  const s = await blobs();
  if (s) await s.setJSON(`github/${key}`, c);
  else memory.set(key, c);
}

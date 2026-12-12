/**
 * Model provider endpoints. On Netlify, the AI Gateway injects ANTHROPIC_API_KEY
 * and OPENAI_API_KEY together with ANTHROPIC_BASE_URL and OPENAI_BASE_URL; the
 * gateway's key only works against the gateway's base URL, so every provider
 * call goes through here instead of hardcoding the public hosts.
 */
const DEFAULTS = {
  anthropic: { env: "ANTHROPIC_BASE_URL", base: "https://api.anthropic.com" },
  openai: { env: "OPENAI_BASE_URL", base: "https://api.openai.com/v1" },
} as const;

export function providerUrl(provider: keyof typeof DEFAULTS, path: string): string {
  const { env, base } = DEFAULTS[provider];
  const configured = process.env[env]?.trim().replace(/\/+$/, "");
  return `${configured || base}${path}`;
}

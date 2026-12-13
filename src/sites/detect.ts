/**
 * What a site is built with, and whether the Surfaced line is on it, from the
 * page's HTML after its scripts ran (String's browser). Lets the install guide
 * ask fewer questions and check the owner's work for them.
 */
export type Builder = "wix" | "squarespace" | "wordpress" | "shopify" | "webflow" | "code" | "other";

export function detectBuilder(html: string): Builder {
  const h = html.toLowerCase();
  if (/static\.wixstatic\.com|wix\.com website builder|x-wix-|_wixcss|wixsite\.com/.test(h)) return "wix";
  if (/squarespace\.com|static1\.squarespace|squarespace-cdn|sqs-block/.test(h)) return "squarespace";
  if (/wp-content\/|wp-includes\/|<meta name="generator" content="wordpress/.test(h)) return "wordpress";
  if (/cdn\.shopify\.com|shopify\.theme/.test(h)) return "shopify";
  if (/webflow\.(js|com)|data-wf-page/.test(h)) return "webflow";
  // Custom code (Next.js, Nuxt, Gatsby, Astro…): usually a GitHub repo, which the Apply agent can change itself.
  if (/\/_next\/|__next_data__|__nuxt|___gatsby|astro-island|data-reactroot|vite\/client/.test(h)) return "code";
  return "other";
}

/** Is this site's Surfaced line on the page? */
export const hasSnippet = (html: string, siteKey: string) => html.includes(`/s/${siteKey}.js`) || html.includes(`data-surfaced`);

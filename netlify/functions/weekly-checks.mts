/**
 * Hourly: start the weekly checks that are due (src/pipeline/watch.ts). The
 * checks run on Netlify Server, which has no time limit; this function only
 * asks it to start them, so it finishes in a second.
 */
export default async () => {
  const site = process.env.URL ?? "https://surfaced-5byo.netlify.app";
  const r = await fetch(`${site}/api/monitor/run-due`, { method: "POST" });
  console.log(`[weekly-checks] ${r.status} ${await r.text()}`);
};

export const config = { schedule: "@hourly" };

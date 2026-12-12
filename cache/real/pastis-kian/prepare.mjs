/** Build the text-only comparison from the pinned audit. All inputs are local. */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { findMentions } from "../../../src/scoring/match.ts";

const revision = "8c736dd5c0ed96178b1b418fe5a1cb589330f863";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const out = join(root, "cache/raw/pastis-kian");
const load = (name) => JSON.parse(execFileSync("git", ["show", revision + ":cache/exports/pastis/" + name + ".json"], { cwd: root, encoding: "utf8", maxBuffer: 10_000_000 }));
const save = (name, value) => writeFile(join(out, name + ".json"), JSON.stringify(value, null, 2) + "\n");
const prompts = load("prompts"), raw = load("raw"), real = load("real");
const excluded = new Set(["pastis_and_serafina_meatpacking", "rh_rooftop_restaurant_and_the_champagne_and_caviar_bar"]);
const roster = load("businesses").filter(b => !excluded.has(b.id));
const sourceLibrary = await readFile(new URL("../pastis-meatpacking/frozen.json", import.meta.url), "utf8");
const library = JSON.parse(sourceLibrary).snapshots;
const sourceKey = (value) => {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) if (key.toLowerCase().startsWith("utm_")) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.hostname.toLowerCase().replace(/^www\./, "") + url.pathname.replace(/\/$/, "") + url.search;
};
const candidates = new Map(Object.values(library).filter(p => p.id !== "pastis-home").map(p => [sourceKey(p.url), p]));
const rows = new Map(raw.map(r => [r.prompt_id + "/" + r.run, r]));
const textOnly = real.map(r => {
  const observation = rows.get(r.prompt + "/" + r.run);
  if (!observation || r.status !== observation.status || r.engine !== observation.engine) throw Error("Unmatched audit row");
  return { ...r, businesses_mentioned_in_order: findMentions(observation.answer_text, roster), raw_text: observation.answer_text };
});
const context = {}, snapshots = { "pastis-home": library["pastis-home"] };
for (const prompt of prompts) {
  const cited = new Set();
  for (const row of raw.filter(r => r.prompt_id === prompt.id)) {
    for (const citation of row.citations) {
      const page = candidates.get(sourceKey(citation.url));
      if (page) { cited.add(page.id); snapshots[page.id] = page; }
    }
  }
  // A target-only context cannot support a competitive comparison.
  context[prompt.id] = cited.size ? ["pastis-home", ...cited] : [];
}
const sha = createHash("sha256").update(sourceLibrary).digest("hex");
const frozen = { id: "pastis-kian-" + revision.slice(0, 7) + "-" + sha.slice(0, 12), context, snapshots };
const mentions = (r) => r.businesses_mentioned_in_order.includes("pastis");
const textHits = new Set(textOnly.filter(mentions).map(r => r.prompt + "/" + r.run));
const cardOnly = raw.filter(r =>
  !textHits.has(r.prompt_id + "/" + r.run) && r.place_cards.some(p => /\bpastis\b/i.test(p.name))
);
const manifest = {
  audit_commit: revision, source_library_sha256: sha, total_prompts: prompts.length, raw_answers: raw.length,
  scored_answers: real.filter(r => r.status === "ok").length,
  target_text: textOnly.filter(mentions).length, target_in_export_including_cards: real.filter(mentions).length,
  card_only: cardOnly.map(r => ({ prompt: r.prompt_id, run: r.run, card_names: r.place_cards.map(p => p.name).filter(n => /\bpastis\b/i.test(n)) })),
  citation_entries: raw.reduce((n, r) => n + r.citations.length, 0),
  quoted_snippets: raw.reduce((n, r) => n + r.citations.filter(c => Boolean(c.snippet?.trim())).length, 0),
  excluded_combined_ids: [...excluded], comparison_roster: roster.length,
  prompts_with_competing_sources: Object.values(context).filter(x => x.length > 1).length,
  missing_context: prompts.filter(p => !context[p.id].length).map(p => ({ id: p.id, split: p.split })),
};
const plan = { prompts: "prompts.json", businesses: "businesses.json", baseline: "frozen.json", real: "real-text.json", target_business_id: "pastis", engines: ["google_ai_mode"], orders: 3, seed: 19, split: "holdout" };
await mkdir(out, { recursive: true });
await Promise.all(Object.entries({ prompts, businesses: roster, "real-text": textOnly, frozen, audit: manifest, "calibrate-holdout": plan }).map(([name,value]) => save(name,value)));
console.log(JSON.stringify(manifest, null, 2));

// Restore just this rehearsal's successful generations into a dedicated replay cache.
const cache = join(out, "replay-cache");
await mkdir(cache, { recursive: true });
const generations = JSON.parse(await readFile(new URL("./generations.json", import.meta.url), "utf8"));
for (const [key, value] of Object.entries(generations)) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid generation key");
  await writeFile(join(cache, key + ".json"), JSON.stringify(value), { mode: 0o600 });
}

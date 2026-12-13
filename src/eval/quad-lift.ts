/**
 * Quad's paired lift test on one simulator lane, with the 2b candidates.
 *
 *   OPENAI_API_KEY=... npx tsx src/eval/quad-lift.ts chatgpt
 *
 * Baseline: 2a's frozen set (cache/exports/quad/2a/frozen-<engine>.json).
 * Candidates: cache/exports/quad/2b/candidates/*.md, each a full replacement for
 * snapshot quad-home. Negative control: 2a's footerControl (a do-nothing edit).
 * runFixTournament picks the best candidate on the 30 tuning prompts and measures
 * it, next to the control, on the 20 held-out prompts. 3 source orders, seed 19.
 *
 * Calls go through a limiter (8 at a time) with retries on rate limits and server
 * errors; the generator id is unchanged, so the simulator cache key is too.
 * Writes cache/exports/quad/2b/lift-<engine>/summary.json and records.json
 * (labels and ids only: no answer text). Raw answers stay in SIMULATOR_CACHE_DIR.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { footerControl } from "../fixes/diagnosis.js";
import { formatLift, runFixTournament, type Candidate } from "../fixes/lift.js";
import type { Business, EngineId, Prompt, SnapshotSet } from "../shared/types.js";
import { modelGenerator, type Generator } from "../simulator/generate.js";
import { createSimulator, withEditedSnapshot } from "../simulator/simulate.js";

const QUAD_2A = "cache/exports/quad/2a";
const CANDIDATES = "cache/exports/quad/2b/candidates";
const SNAPSHOT = "quad-home";
const SEED = 19;
const ORDERS = 3;

/** Run at most `limit` generations at once, retrying transient failures. */
export function throttled(inner: Generator, limit = 8, retries = 3, onCall?: () => void): Generator {
  let active = 0;
  const queue: Array<() => void> = [];
  const acquire = () => new Promise<void>((go) => (active < limit ? (active++, go()) : queue.push(() => (active++, go()))));
  const release = () => {
    active--;
    queue.shift()?.();
  };
  const transient = (e: unknown) => /HTTP (?:429|5\d\d)|timed out|request failed/.test(e instanceof Error ? e.message : "");
  return {
    id: inner.id,
    async generate(request) {
      await acquire();
      try {
        for (let attempt = 0; ; attempt++) {
          try {
            onCall?.();
            return await inner.generate(request);
          } catch (e) {
            if (attempt >= retries || !transient(e)) throw e;
            await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
          }
        }
      } finally {
        release();
      }
    },
  };
}

const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

async function main() {
  const engine = (process.argv[2] ?? "chatgpt") as EngineId;
  const [prompts, businesses, baseline, manifest] = await Promise.all([
    read<Prompt[]>("cache/exports/quad/prompts.json"),
    read<Business[]>("cache/exports/quad/businesses.json"),
    read<SnapshotSet>(path.join(QUAD_2A, `frozen-${engine}.json`)),
    read<{ candidates: Array<{ id: string; label: string; file: string }> }>(path.join(CANDIDATES, "manifest.json")),
  ]);
  const target = businesses.find((b) => b.id === "quad")!;
  const page = baseline.snapshots[SNAPSHOT]!;
  const candidates: Candidate[] = await Promise.all(
    manifest.candidates.map(async (c) => ({
      id: c.id,
      label: c.label,
      set: withEditedSnapshot(baseline, page, await readFile(path.join(CANDIDATES, c.file), "utf8"), `${baseline.id}-2b-${c.id}`),
    })),
  );
  let calls = 0;
  const simulate = createSimulator({
    businesses,
    generators: { [engine]: throttled(modelGenerator(engine), 8, 3, () => {
      if (++calls % 50 === 0) console.error(`${calls} generation calls`);
    }) },
  });
  const started = Date.now();
  const t = await runFixTournament({
    simulate,
    prompts,
    target,
    baseline,
    candidates,
    negativeControl: footerControl(baseline, SNAPSHOT).set,
    options: { engines: [engine], orders: ORDERS, seed: SEED },
  });

  const strip = (rs: typeof t.records.baseline) =>
    rs.map(({ prompt, run, engine, status, businesses_mentioned_in_order, cited_urls, snapshot_set_id, error }) => ({
      prompt, run, engine, status, snapshot_set_id, error,
      quad_named: businesses_mentioned_in_order.includes("quad"),
      named: businesses_mentioned_in_order,
      quad_cited: cited_urls.some((u) => u.startsWith(page.url)),
    }));
  const summary = {
    engine,
    orders: ORDERS,
    seed: SEED,
    minutes: Math.round((Date.now() - started) / 600) / 100,
    generation_calls: calls,
    tuning: t.tuning.map((x) => ({ id: x.id, label: x.label, text: formatLift(x.lift), lift: x.lift })),
    winner: t.winner,
    heldout: t.heldout && { text: formatLift(t.heldout), lift: t.heldout },
    negative_control: t.negative_control && { text: formatLift(t.negative_control), lift: t.negative_control },
    verdict: t.verdict,
  };
  const out = `cache/exports/quad/2b/lift-${engine}`;
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  await writeFile(
    path.join(out, "records.json"),
    JSON.stringify({
      baseline: strip(t.records.baseline),
      candidates: Object.fromEntries(Object.entries(t.records.candidates).map(([k, v]) => [k, strip(v)])),
      negative_control: strip(t.records.negative_control),
    }, null, 2) + "\n",
  );
  for (const x of summary.tuning) console.log(`tuning  ${x.id.padEnd(20)} ${x.text}`);
  console.log(`winner  ${t.winner?.id}`);
  if (summary.heldout) console.log(`heldout ${summary.heldout.text}`);
  if (summary.negative_control) console.log(`control ${summary.negative_control.text}`);
  console.log(`verdict ${JSON.stringify(t.verdict)}`);
  console.log(`${calls} calls in ${summary.minutes} min`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

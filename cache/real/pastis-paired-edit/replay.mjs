import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateLift, judgeLift } from "../../../src/fixes/lift.ts";
import { footerControl } from "../../../src/fixes/diagnosis.ts";
import { testChange, TestChangeError, ORDERS, SEED } from "../../../src/pipeline/test-change.ts";
import { modelGenerator } from "../../../src/simulator/generate.ts";
import { createSimulator, seededShuffle } from "../../../src/simulator/simulate.ts";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const json = async (path) => JSON.parse(await read(path));
const save = (path, value) => writeFile(new URL(path, import.meta.url), JSON.stringify(value, null, 2) + "\n");
const hash = (value) => createHash("sha256").update(value).digest();
const optionalCache = async (path) => {
  try {
    return await json(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {};
  }
};

const mode = process.argv[2];
assert.ok([undefined, "--record", "--resume-footer", "--new-edit", "--dashboard"].includes(mode), "Unknown mode");
const resume = mode === "--resume-footer";
const live = mode === "--record" || resume;
const plan = await json("./plan.json");
for (const [path, digest] of Object.entries(plan.sha256)) {
  assert.equal(hash(await read("../" + path)).toString("hex"), digest, path);
}
const [prompts, businesses, frozen, edit, footer] = await Promise.all([
  json("../pastis-meatpacking/prompts.json"), json("../pastis-meatpacking/businesses.json"),
  json("../pastis-meatpacking/frozen.json"), read("./edit.md"), read("./control.md"),
]);
const engine = "google_ai_mode";
const baseline = frozen.snapshots["pastis-home"].markdown.trimEnd();
const fixedFooter = footerControl(frozen, "pastis-home").set.snapshots["pastis-home~edit"].markdown;
assert.equal(fixedFooter, baseline + "\n\n" + footer.trim() + "\n");
assert.equal(fixedFooter, await read("../pastis-meatpacking/pastis-footer-control.md"));
assert.equal(ORDERS, plan.orders);
assert.equal(SEED, plan.seed);
assert.ok(prompts.every(({ id }) => frozen.context[id].includes("pastis-home")));

process.env.SIMULATOR_GOOGLE_PROVIDER = "anthropic";
const generatorId = modelGenerator(engine).id;
assert.equal(JSON.parse(generatorId)[1], plan.model);
const cacheDir = await mkdtemp(join(tmpdir(), "pastis-paired-"));
process.env.SIMULATOR_CACHE_DIR = cacheDir;
if (live) delete process.env.CACHE_ONLY;
else {
  process.env.CACHE_ONLY = "1";
  for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_WORKSPACE_ID", "OPENAI_API_KEY", "GEMINI_API_KEY", "STRING_API_KEY"]) {
    delete process.env[name];
  }
  await import("./deny-transport.mjs");
}

// Use the simulator's exact cache identity to seed and export only these generations.
function cacheKey(set, prompt, run) {
  const seed = hash(JSON.stringify([SEED, prompt.id, run])).readUInt32BE();
  const sources = seededShuffle(set.context[prompt.id], seed).map((id) => {
    const { url, markdown } = set.snapshots[id];
    return { url, markdown };
  });
  const request = { prompt: prompt.text, run, seed, sources };
  return hash(JSON.stringify(["open-names-v1", engine, generatorId, prompt.id, request])).toString("hex");
}

const captured = {};
const cacheStats = { seeded: 0, logical_requests: 0, retries: 0, http_status: {}, transport_errors: 0, input_tokens: 0, output_tokens: 0 };
const previousRun = resume ? await json("./run.json") : undefined;
const previousAnswers = resume ? await json("./answers.json") : undefined;
const unscoredBaseline = previousAnswers?.unchanged.filter(({ status }) => status === "error") ?? [];
const footerMissing = previousAnswers?.footer.filter(({ status }) => status === "error") ?? [];
if (resume) {
  assert.equal(previousRun.status, "incomplete");
  assert.equal(previousRun.http_status[200], 90);
  assert.equal(unscoredBaseline.length, 2);
  assert.equal(footerMissing.length, 2);
  assert.ok(unscoredBaseline.every(({ error }) => error === "Invalid simulator recommendation: unknown passage or business"));
  assert.ok(footerMissing.every(({ error }) => error === "Claude Haiku simulator request failed"));
}
const fetched = globalThis.fetch;
let providerBlocker;
let firstRequest;
if (live) {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    const isFirst = !firstRequest;
    if (!isFirst) await firstRequest;
    if (providerBlocker) throw new Error("Recording stopped due to provider error");
    assert.ok(cacheStats.logical_requests < (resume ? footerMissing.length : plan.request_budget.logical_requests_max));
    cacheStats.logical_requests++;
    const send = async () => {
      let response;
      try {
        response = await fetched(url, init);
      } catch (error) {
        cacheStats.transport_errors++;
        throw error;
      }
      cacheStats.http_status[response.status] = (cacheStats.http_status[response.status] ?? 0) + 1;
      if (response.ok) {
        const usage = (await response.clone().json().catch(() => null))?.usage;
        cacheStats.input_tokens += usage?.input_tokens ?? 0;
        cacheStats.output_tokens += usage?.output_tokens ?? 0;
      } else if (!transient(response.status)) {
        const body = await response.clone().json().catch(() => null);
        const message = String(body?.error?.message ?? "");
        const reason = /credit balance|billing|insufficient funds/i.test(message) ? "funding"
          : [401, 403].includes(response.status) ? "authentication or workspace access" : "provider rejected request";
        providerBlocker = `Anthropic HTTP ${response.status} (${reason})`;
      }
      return response;
    };
    const request = async () => {
      const retry = async () => {
        cacheStats.retries++;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return send();
      };
      let response;
      try {
        response = await send();
      } catch (error) {
        if (init.signal.aborted) throw error;
        return retry();
      }
      if (!transient(response.status) || init.signal.aborted) return response;
      await response.body?.cancel();
      return retry();
    };
    const pending = request();
    if (isFirst) firstRequest = pending.then(() => {}, () => {});
    return pending;
  };
}

function transient(status) {
  return [408, 429].includes(status) || status >= 500;
}

try {
  const known = {
    ...(live ? await optionalCache("../pastis-kian/generations.json") : {}),
    ...await optionalCache("./generations.json"),
  };
  for (const { key } of unscoredBaseline) delete known[key];
  for (const [key, answer] of Object.entries(known)) {
    assert.match(key, /^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(answer).sort(), ["cited_urls", "created_at", "raw_text"]);
    assert.equal(typeof answer.raw_text, "string");
    assert.ok(Number.isFinite(Date.parse(answer.created_at)));
    assert.ok(answer.cited_urls.every((url) => !new URL(url).username && !new URL(url).password));
  }

  const simulate = createSimulator({ businesses });
  const seeded = new Set();
  const keysUsed = new Set();
  async function collect(text, priorBaseline) {
    const arms = [];
    let dashboard;
    try {
      dashboard = await testChange({ report: "pastis", text }, async (usedPrompts, set, options) => {
        assert.deepEqual(usedPrompts, prompts);
        assert.deepEqual(options, { engine, orders: ORDERS, seed: SEED });
        const edited = set.id !== frozen.id;
        const keys = usedPrompts.flatMap((p) => Array.from({ length: ORDERS }, (_, run) => cacheKey(set, p, run)));
        for (const key of keys) {
          keysUsed.add(key);
          if (!seeded.has(key) && Object.hasOwn(known, key)) {
            seeded.add(key);
            await writeFile(join(cacheDir, key + ".json"), JSON.stringify(known[key]), { mode: 0o600 });
          }
        }
        if (!edited && priorBaseline?.records.some(({ status }) => status === "error")) {
          // Keep failed baseline rows paired too. Errors intentionally are not cache entries.
          assert.deepEqual(keys, priorBaseline.keys);
          arms.push(priorBaseline);
          return priorBaseline.records;
        }
        if (resume) {
          const allowed = new Set(footerMissing.map(({ key }) => key));
          assert.ok(keys.every((key) => Object.hasOwn(known, key) || allowed.has(key)));
        }
        const records = await simulate(usedPrompts, set, options);
        arms.push({ edited, keys, records });
        return records;
      });
    } catch (error) {
      if (!(error instanceof TestChangeError) || error.status !== 502) throw error;
      dashboard = { status: error.status, message: error.message };
    }
    return { dashboard, before: arms.find((arm) => !arm.edited), after: arms.find((arm) => arm.edited) };
  }

  const originalBaseline = previousAnswers && {
    edited: false,
    keys: previousAnswers.unchanged.map(({ key }) => key),
    records: previousAnswers.unchanged.map(({ key, ...row }) => row),
  };
  const rewrite = await collect(edit, originalBaseline);
  const control = await collect(footer, rewrite.before);
  assert.deepEqual(rewrite.before.keys, control.before.keys);
  assert.equal(keysUsed.size, plan.planned_rows.total);
  for (const key of keysUsed) {
    try {
      captured[key] = JSON.parse(await readFile(join(cacheDir, key + ".json"), "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  cacheStats.seeded = seeded.size;
  const records = { unchanged: rewrite.before.records, rewrite: rewrite.after.records, footer: control.after.records };
  const target = businesses.find(({ id }) => id === "pastis");
  const dashboard = { rewrite: rewrite.dashboard, footer: control.dashboard };
  const recordedAnswers = Object.fromEntries(Object.entries(records).map(([arm, rows]) =>
    [arm, rows.map(({ created_at, ...row }) => row)]));
  const score = (before, after, ids) => estimateLift(before, after, ids, target, 2000, SEED);
  const matched = (arms) => records.unchanged.map((_, index) => index).filter((index) =>
    arms.every((arm) => records[arm][index].status === "ok"));
  for (const [arm, rows] of Object.entries(records)) {
    assert.deepEqual(rows.map(({ prompt, run }) => [prompt, run]), records.unchanged.map(({ prompt, run }) => [prompt, run]), arm);
  }
  const splits = {};
  for (const split of ["all", "holdout", "tuning"]) {
    const ids = prompts.filter((p) => split === "all" || p.split === split).map(({ id }) => id);
    const compare = (arm, indices) => score(indices.map((i) => records.unchanged[i]), indices.map((i) => records[arm][i]), ids);
    const triplets = matched(["unchanged", "rewrite", "footer"]);
    const fullRewrite = score(records.unchanged, records.rewrite, ids);
    const fullFooter = score(records.unchanged, records.footer, ids);
    splits[split] = {
      all_rows: { rewrite: fullRewrite, footer: fullFooter },
      matched_pairs: {
        rewrite: compare("rewrite", matched(["unchanged", "rewrite"])),
        footer: compare("footer", matched(["unchanged", "footer"])),
      },
      matched_triplets: { rewrite: compare("rewrite", triplets), footer: compare("footer", triplets) },
      lift_rule: judgeLift(fullRewrite, fullFooter),
    };
  }
  const results = { dashboard, splits };

  if (live) {
    const complete = Object.keys(captured).length + unscoredBaseline.length === keysUsed.size;
    const run = {
      finished_at: new Date().toISOString(),
      status: complete ? "complete" : "incomplete",
      blocker: providerBlocker ?? null,
      expected_generations: keysUsed.size,
      exact_generations: Object.keys(captured).length,
      ...cacheStats,
      ...(resume ? {
        initial_capture: previousRun,
        excluded_baseline_repeats: unscoredBaseline.map(({ prompt, run, key }) => ({ prompt, run, key })),
      } : {}),
    };
    if (Object.keys(captured).length) await save("./generations.json", captured);
    await save("./run.json", run);
    await save("./results.json", results);
    await save("./answers.json", Object.fromEntries(Object.entries(records).map(([arm, rows]) =>
      [arm, rows.map((row, index) => {
        const key = { unchanged: rewrite.before, rewrite: rewrite.after, footer: control.after }[arm].keys[index];
        return { key, ...row };
      })])));
    console.log(JSON.stringify(run, null, 2));
    if (!complete) process.exitCode = 1;
  } else {
    // Exercise the unwrapped dashboard entry point in a fresh cache with transport denied.
    const check = async (text) => {
      try {
        return await testChange({ report: "pastis", text });
      } catch (error) {
        if (!(error instanceof TestChangeError) || error.status !== 502) throw error;
        return { status: error.status, message: error.message };
      }
    };
    if (mode === "--new-edit") {
      const unseen = await collect(edit + "\n\nOffline replay miss check.");
      assert.equal(unseen.after.records.length, plan.planned_rows.all_per_arm);
      assert.ok(unseen.after.records.every(({ status, error }) =>
        status === "error" && error === "Simulator cache miss in CACHE_ONLY mode"));
      assert.deepEqual(await check(edit + "\n\nOffline replay miss check."), unseen.dashboard);
      console.log(JSON.stringify({ uncached_after_misses: unseen.after.records.length, dashboard: unseen.dashboard }, null, 2));
    } else {
      assert.deepEqual(await check(edit), dashboard.rewrite);
      assert.deepEqual(await check(footer), dashboard.footer);
      const run = await json("./run.json");
      assert.equal(Object.keys(captured).length, run.exact_generations);
      if (run.status === "complete") {
        assert.deepEqual(results, await json("./results.json"));
        const saved = await json("./answers.json");
        for (const [arm, rows] of Object.entries(saved)) {
          assert.deepEqual(rows.map(({ key, created_at, ...row }) => {
            if (row.status === "error") {
              assert.ok(!Object.hasOwn(captured, key));
              return { ...row, error: "Simulator cache miss in CACHE_ONLY mode" };
            }
            assert.equal(captured[key]?.created_at, created_at);
            return row;
          }), recordedAnswers[arm]);
        }
      }
      if (mode === "--dashboard") {
        assert.equal(run.status, "complete", "Dashboard replay needs all recorded generations");
        for (const signal of ["SIGINT", "SIGTERM"]) {
          process.once(signal, async () => {
            await rm(cacheDir, { recursive: true, force: true });
            process.exit(0);
          });
        }
        await import("../../../scripts/dev-server.ts");
        await new Promise(() => {});
      } else {
        console.log(JSON.stringify({ ...run, replayed_generations: Object.keys(captured).length, dashboard, splits }, null, 2));
      }
    }
  }
} finally {
  await rm(cacheDir, { recursive: true, force: true });
}

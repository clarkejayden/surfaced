import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { footerControl } from "../../../../src/fixes/diagnosis.js";
import { runFixTournament } from "../../../../src/fixes/lift.js";
import type { Business, EngineId, Prompt, SnapshotSet } from "../../../../src/shared/types.js";
import type { GeneratorRequest } from "../../../../src/simulator/generate.js";
import { createSimulator, withEditedSnapshot } from "../../../../src/simulator/simulate.js";

const engines: EngineId[] = ["google_ai_mode", "chatgpt"];
const defaultPrompt = "columbia.events_app.none.short";
const snapshotId = "quad-home";
const targetId = "quad";
const seed = 19;
const candidateBlock = "\n\n## About Quad\n\nQuad brings campus events and student opportunities together in one website.\n";
const read = async <T>(path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8")) as T;
const localPath = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const frozenFile = (engine: EngineId) => `frozen-${engine}.json`;

const [prompts, businesses] = await Promise.all([
  read<Prompt[]>("../prompts.json"), read<Business[]>("../businesses.json"),
]);
const target = businesses.find(({ id }) => id === targetId);
assert.ok(target && target.name === "Quad");

function ownedPage(set: SnapshotSet) {
  const page = set.snapshots[snapshotId];
  assert.ok(page && page.business_id === targetId && page.kind === "own_site" && page.url === "https://joinquad.ai");
  assert.ok(prompts.every(({ id }) => set.context[id]?.filter((source) => source === snapshotId).length === 1));
  return page;
}

async function writePlan(engine: EngineId, promptId: string) {
  const baseline = await read<SnapshotSet>(frozenFile(engine));
  const page = ownedPage(baseline);
  const prompt = prompts.find(({ id }) => id === promptId);
  assert.ok(prompt, `Unknown audit prompt: ${promptId}`);
  const dir = await mkdtemp(join(tmpdir(), "quad-2b-"));
  await writeFile(join(dir, "prompts.json"), JSON.stringify([prompt], null, 2) + "\n");
  await writeFile(join(dir, "edit.md"), page.markdown.trimEnd() + candidateBlock);
  const plan = {
    prompts: "prompts.json",
    businesses: localPath("../businesses.json"),
    baseline: localPath(frozenFile(engine)),
    target_business_id: targetId,
    engines: [engine],
    orders: 1,
    seed,
    edit: { snapshot_id: snapshotId, markdown_file: "edit.md", set_id: `${baseline.id}-example-edit` },
  };
  const planFile = join(dir, "plan.json");
  await writeFile(planFile, JSON.stringify(plan, null, 2) + "\n");
  console.log(planFile);
}

async function smoke() {
  const cacheDir = await mkdtemp(join(tmpdir(), "quad-2b-mock-"));
  delete process.env.CACHE_ONLY;
  const tuning = prompts.find(({ id }) => id === defaultPrompt)!;
  const holdout = prompts.find(({ id }) => id === "columbia.club_events.none.short")!;
  assert.equal(tuning.split, "tuning");
  assert.equal(holdout.split, "holdout");

  for (const engine of engines) {
    const baseline = await read<SnapshotSet>(frozenFile(engine));
    const page = ownedPage(baseline);
    const markdown = page.markdown.trimEnd() + candidateBlock;
    const edited = withEditedSnapshot(baseline, page, markdown, `${baseline.id}-example-edit`);
    const control = footerControl(baseline, snapshotId).set;
    for (const set of [edited, control]) {
      const replacement = set.snapshots[`${snapshotId}~edit`]!;
      assert.equal(replacement.edited_from, snapshotId);
      assert.equal(replacement.url, page.url);
      assert.equal(replacement.business_id, targetId);
      assert.notEqual(replacement.markdown, page.markdown);
      for (const [id, sources] of Object.entries(baseline.context)) {
        assert.deepEqual(set.context[id], sources.map((source) => source === snapshotId ? replacement.id : source));
        for (const source of sources.filter((source) => source !== snapshotId)) {
          assert.deepEqual(set.snapshots[source], baseline.snapshots[source]);
        }
      }
    }

    const requests: GeneratorRequest[] = [];
    const simulate = createSimulator({
      businesses,
      cacheDir,
      generators: {
        [engine]: {
          id: "quad-2b-handoff-mock-v1",
          async generate(request: GeneratorRequest) {
            requests.push(request);
            const index = request.sources.findIndex(({ url }) => url === page.url);
            assert.ok(index >= 0);
            return { recommendations: [{
              name: "quad", source: index + 1, excerpt: "# quad · campus events, clubs, and college opportunities",
            }] };
          },
        },
      },
    });
    assert.ok(target);
    const tournament = await runFixTournament({
      simulate, target, baseline, prompts: [tuning, holdout],
      candidates: [{ id: "example", label: "Example homepage edit", set: edited }],
      negativeControl: control,
      options: { engines: [engine], orders: 1, seed, resamples: 10 },
    });
    assert.equal(tournament.winner?.id, "example");
    const { baseline: before, candidates, negative_control: negative } = tournament.records;
    const after = candidates.example!;
    assert.deepEqual(before.map(({ prompt }) => prompt), [tuning.id, holdout.id]);
    assert.deepEqual(after.map(({ prompt }) => prompt), [tuning.id, holdout.id]);
    assert.deepEqual(negative.map(({ prompt }) => prompt), [holdout.id]);
    assert.equal(requests.length, 5);
    for (const record of [...before, ...after, ...negative]) {
      assert.equal(record.status, "ok", record.error);
      assert.deepEqual(record.cited_urls, [page.url]);
    }
    for (const prompt of [tuning, holdout]) {
      const paired = requests.filter((request) => request.prompt === prompt.text);
      const original = paired.find(({ sources }) =>
        sources.some(({ url, markdown }) => url === page.url && markdown === page.markdown))!;
      const candidate = paired.find(({ sources }) =>
        sources.some((source) => source.url === page.url && source.markdown === markdown))!;
      assert.ok(original && candidate);
      assert.deepEqual(candidate, {
        ...original,
        sources: original.sources.map((source) => source.url === page.url ? { ...source, markdown } : source),
      });
    }
    console.log(`${engine}: 50 context swaps verified, 2 before/after pairs and 1 control through 2b (mock generation)`);
  }
}

const [command, engine, promptId, ...extra] = process.argv.slice(2);
if (command === "smoke" && !engine) {
  await smoke();
} else if (command === "plan" && engines.includes(engine as EngineId) && !extra.length) {
  await writePlan(engine as EngineId, promptId ?? defaultPrompt);
} else {
  console.error("Usage: handoff.ts smoke | handoff.ts plan <google_ai_mode|chatgpt> [prompt_id]");
  process.exitCode = 1;
}

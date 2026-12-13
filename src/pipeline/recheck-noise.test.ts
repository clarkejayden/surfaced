import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { rng, score, type RawAnswer, type Scored } from "../eval/real-variance.js";
import type { Business, Prompt } from "../shared/types.js";
import { ANSWER_AGREEMENT, changeNoise, FALSE_ALARM, estimateAgreement, judgeChange, namingRate, type QuestionShape } from "./recheck-noise.js";
import { Roster } from "./roster.js";

const shape = (questions: number, before: number, after: number): QuestionShape[] => Array.from({ length: questions }, () => ({ before, after }));

test("the noise spread is a proper distribution, symmetric when both sides have the same shape", () => {
  const { dist } = changeNoise(shape(10, 1, 1), 0.3);
  assert.equal(dist.length, 21);
  assert.ok(Math.abs(dist.reduce((s, p) => s + p, 0) - 1) < 1e-9);
  for (let d = 1; d <= 10; d++) assert.ok(Math.abs(dist[10 + d]! - dist[10 - d]!) < 1e-12);
});

test("10 questions asked once each side: 3 stands out for a business named in 10-30% of answers, 4 around 50%", () => {
  // The Quad regulars (named for 5-17 of 50 questions a run) sit at 10-35%; README.md there says
  // 3+ of 10 happens in only 2-4% of unchanged draws.
  for (const rate of [0.1, 0.12, 0.15, 0.2, 0.3]) assert.deepEqual(pick(changeNoise(shape(10, 1, 1), rate)), { up: 3, down: 3 }, `rate ${rate}`);
  assert.deepEqual(pick(changeNoise(shape(10, 1, 1), 0.5)), { up: 4, down: 4 });
});

test("more answers per side means less noise", () => {
  for (const rate of [0.1, 0.3, 0.5]) {
    const one = changeNoise(shape(10, 1, 1), rate);
    const three = changeNoise(shape(10, 3, 3), rate);
    assert.ok(three.up! <= one.up!, `rate ${rate}`);
    // The spread itself is narrower: less chance of moving at all.
    assert.ok(three.dist[10]! > one.dist[10]!, `rate ${rate}`);
  }
  // A full report against a full report: 50 questions x 3 runs.
  assert.deepEqual(pick(changeNoise(shape(50, 3, 3), 0.3)), { up: 6, down: 6 });
});

test("a business AI never named: any mention is a signal", () => {
  // Quad: 0 of 150 answers in its report, then named once in a 10-question re-check.
  const v = judgeChange({ questions: shape(10, 3, 1), before: 0, after: 1, rate: namingRate(0, 150) });
  assert.equal(v.verdict, "likely_real");
  assert.equal(v.needed.up, 1);
  // Never named in only 10 answers is weaker evidence: one mention could still be chance.
  assert.equal(judgeChange({ questions: shape(10, 1, 1), before: 0, after: 1, rate: namingRate(0, 10) }).verdict, "normal_variation");
});

test("Joe's Pizza going from 8 to 9 of 10 with nothing changed is normal variation", () => {
  const v = judgeChange({ questions: shape(10, 1, 1), before: 8, after: 9, rate: namingRate(8, 10) });
  assert.equal(v.verdict, "normal_variation");
  assert.match(v.reason, /^Within normal variation: up 1 of 10\./);
});

test("a big move is likely real, in either direction", () => {
  const up = judgeChange({ questions: shape(10, 1, 1), before: 1, after: 5, rate: namingRate(1, 10) });
  assert.equal(up.verdict, "likely_real");
  assert.match(up.reason, /^Likely real: up 4 of 10\./);
  assert.ok(up.chance < 0.025);
  const down = judgeChange({ questions: shape(10, 3, 1), before: 6, after: 1, rate: namingRate(18, 150) });
  assert.equal(down.verdict, "likely_real");
  assert.match(down.reason, /^Likely real: down 5 of 10\./);
});

test("no move, or too few questions to tell", () => {
  assert.equal(judgeChange({ questions: shape(10, 1, 1), before: 4, after: 4, rate: 0.4 }).reason, "No change on these 10 questions.");
  const one = judgeChange({ questions: shape(1, 1, 1), before: 0, after: 1, rate: 0.3 });
  assert.equal(one.verdict, "normal_variation");
  assert.deepEqual(one.needed, { up: null, down: null });
});

test("a business's own repeat answers set its noise, pulled toward the measured average", () => {
  const q = (yes: number, answers: number) => ({ yes, answers });
  // No question asked twice: nothing to go on but the Quad figure.
  assert.ok(Math.abs(estimateAgreement([q(1, 1), q(0, 1), q(0, 1)], 0.3) - ANSWER_AGREEMENT) < 1e-9);
  // 50 questions x 3 answers at 30%: always agreeing reads steadier, often split reads flippier.
  const steady = estimateAgreement([...Array(15)].map(() => q(3, 3)).concat([...Array(35)].map(() => q(0, 3))), 0.3);
  const flippy = estimateAgreement([...Array(45)].map(() => q(1, 3)).concat([...Array(5)].map(() => q(0, 3))), 0.3);
  assert.ok(steady > 0.8 && flippy < 0.2, `steady ${steady.toFixed(2)}, flippy ${flippy.toFixed(2)}`);
  // Steadier answers mean a smaller move stands out.
  assert.ok(changeNoise(shape(10, 3, 1), 0.3, steady).up! < changeNoise(shape(10, 3, 1), 0.3, flippy).up!);
});

// Against the measured noise: real Google AI Mode and ChatGPT answers for Quad's 50 questions,
// 3 runs on Dec 12 and 3 more of AI Mode on Dec 13, with nothing changed in between.

const DIR = new URL("../../cache/exports/quad/", import.meta.url);
const read = async <T>(f: string) => JSON.parse(await readFile(new URL(f, DIR), "utf8")) as T;

async function quad() {
  const businesses = await read<Business[]>("businesses.json");
  const prompts = (await read<Prompt[]>("prompts.json")).map((p) => p.id);
  const roster = new Roster(businesses[0]!, businesses.slice(1));
  const rows = [...score(await read<RawAnswer[]>("raw.json"), "d1", roster), ...score(await read<RawAnswer[]>("variance/raw-2026-12-13.json"), "d2", roster)].filter((r) => r.ok);
  return { rows, prompts };
}

/** Businesses named for at least 5 of the 50 questions in an average run. */
function regulars(rows: Scored[]): string[] {
  const runs = new Set(rows.map((r) => `${r.day}|${r.run}`)).size;
  const count = new Map<string, number>();
  for (const r of rows) for (const id of new Set(r.named)) count.set(id, (count.get(id) ?? 0) + 1);
  return [...count].filter(([, n]) => n / runs >= 5).map(([id]) => id);
}

test("ANSWER_AGREEMENT matches how alike repeat Google AI Mode answers are in the Quad data", async () => {
  const { rows } = await quad();
  const ai = rows.filter((r) => r.engine === "google_ai_mode");
  const byQ = new Map<string, Scored[]>();
  for (const r of ai) byQ.set(r.prompt, [...(byQ.get(r.prompt) ?? []), r]);
  let flips = 0;
  let coinFlips = 0;
  for (const id of regulars(ai)) {
    let yes = 0, n = 0, disagree = 0, pairs = 0;
    for (const rs of byQ.values()) {
      const xs = rs.map((r) => r.named.includes(id));
      yes += xs.filter(Boolean).length;
      n += xs.length;
      for (let i = 0; i < xs.length; i++) {
        for (let j = i + 1; j < xs.length; j++) {
          pairs++;
          if (xs[i] !== xs[j]) disagree++;
        }
      }
    }
    const rate = yes / n;
    flips += disagree / pairs; // how often two answers to one question disagree
    coinFlips += 2 * rate * (1 - rate); // how often they would if every answer were a fresh coin flip
  }
  const agreement = 1 - flips / coinFlips;
  assert.ok(Math.abs(agreement - ANSWER_AGREEMENT) < 0.02, `measured ${agreement.toFixed(3)}`);
});

test("on real unchanged answers, no more than FALSE_ALARM of re-checks are called likely real", async () => {
  const { rows, prompts } = await quad();
  type Side = { day: string; runs: number[]; report: boolean };
  const setups: Array<[string, string, Side, Side]> = [
    ["AI Mode, 10x1 vs 10x1, same day", "google_ai_mode", { day: "d1", runs: [0], report: false }, { day: "d1", runs: [1], report: false }],
    ["AI Mode, 10x1 vs 10x1, a day apart", "google_ai_mode", { day: "d1", runs: [0], report: false }, { day: "d2", runs: [2], report: false }],
    ["AI Mode, 50x3 report vs 10x1 re-check", "google_ai_mode", { day: "d1", runs: [0, 1, 2], report: true }, { day: "d2", runs: [0], report: false }],
    ["AI Mode, 50x3 vs 50x3", "google_ai_mode", { day: "d1", runs: [0, 1, 2], report: true }, { day: "d2", runs: [0, 1, 2], report: true }],
    ["ChatGPT, 10x1 vs 10x1", "chatgpt", { day: "d1", runs: [0], report: false }, { day: "d1", runs: [1], report: false }],
  ];
  for (const [label, engine, B, A] of setups) {
    const mine = rows.filter((r) => r.engine === engine);
    const answers = (s: Side, q: string, id: string) => mine.filter((r) => r.day === s.day && s.runs.includes(r.run) && r.prompt === q).map((r) => r.named.includes(id));
    const named = (xs: boolean[]) => xs.filter(Boolean).length;
    let alarms = 0;
    let draws = 0;
    for (const id of regulars(mine.filter((r) => r.day === "d1"))) {
      const at = new Map(prompts.map((q) => [q, { b: answers(B, q, id), a: answers(A, q, id) }]));
      const rand = rng(19);
      for (let d = 0; d < 300; d++) {
        const qs = [...prompts];
        for (let i = qs.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [qs[i], qs[j]] = [qs[j]!, qs[i]!];
        }
        const pick = qs.slice(0, 10).filter((q) => at.get(q)!.b.length && at.get(q)!.a.length);
        const before = pick.filter((q) => named(at.get(q)!.b) * 2 > at.get(q)!.b.length).length;
        const after = pick.filter((q) => named(at.get(q)!.a) * 2 > at.get(q)!.a.length).length;
        // The baseline rate comes from every answer in the before check, as compareChecks does.
        const base = (B.report ? prompts : pick).map((q) => at.get(q)!.b);
        const rate = namingRate(base.reduce((s, xs) => s + named(xs), 0), base.reduce((s, xs) => s + xs.length, 0));
        // So does the business's own agreement, from its repeat answers within each check.
        const repeats = [...base, ...pick.map((q) => at.get(q)!.a)].map((xs) => ({ yes: named(xs), answers: xs.length }));
        const agreement = estimateAgreement(repeats, rate);
        const v = judgeChange({ questions: pick.map((q) => ({ before: at.get(q)!.b.length, after: at.get(q)!.a.length })), before, after, rate, agreement });
        draws++;
        if (v.verdict === "likely_real") alarms++;
      }
    }
    assert.ok(draws > 0, label);
    // Measured: 1.9-4.9% for the regulars, well inside the 10% allowed.
    assert.ok(alarms / draws <= FALSE_ALARM, `${label}: ${((alarms / draws) * 100).toFixed(1)}% called likely real`);
  }
});

function pick(n: { up: number | null; down: number | null }) {
  return { up: n.up, down: n.down };
}

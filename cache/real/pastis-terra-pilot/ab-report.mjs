import assert from "node:assert/strict";
import { findMentions } from "../../../src/scoring/match.ts";

const arms = ["audit", "baseline", "places"];
const runs = [0, 1];
const rate = (count, total) => total ? count / total : null;
const scored = row => row?.status === "ok";
const classify = row => !row || (row.status === "error" && /cache miss in cache_only mode/i.test(row.error))
  ? "missing" : row.status;
const key = (prompt, run) => JSON.stringify([prompt, run]);

function indexRows(rows, prompts, arm) {
  const expected = new Set(prompts.flatMap(({ id }) => runs.map(run => key(id, run))));
  const indexed = new Map();
  for (const row of rows) {
    const slot = key(row.prompt, row.run);
    assert.ok(expected.has(slot) && !indexed.has(slot) && row.engine === "chatgpt" &&
      row.source === (arm === "audit" ? "real" : "simulated") &&
      ["ok", "error", "no_answer"].includes(row.status), `Unexpected or duplicate ${arm} row`);
    indexed.set(slot, row);
  }
  return indexed;
}

export function evidenceCoverage(baseline, augmented, queries, businesses) {
  return Object.fromEntries(queries.map(({ prompt, returned, usable, candidates }) => {
    const pages = set => set.context[prompt].map(id => set.snapshots[id]);
    const before = pages(baseline);
    const after = pages(augmented);
    const ids = sources => [...new Set(sources.flatMap(({ markdown }) => findMentions(markdown, businesses)))].sort();
    const beforeIds = ids(before);
    const afterIds = ids(after);
    const introduced = candidates.filter(({ url, name }) =>
      after.slice(before.length).some(page => page.url === url) && !before.some(({ markdown }) =>
        findMentions(markdown, [{ id: url, name, aliases: [], domains: [] }]).length));
    return [prompt, {
      returned, usable, frozen: candidates.length, duplicateBaselineUrl: before.length + candidates.length - after.length,
      baselineSources: before.length, augmentedSources: after.length,
      baselineVenueIds: beforeIds, addedVenueIds: afterIds.filter(id => !beforeIds.includes(id)),
      newListingNames: introduced.map(({ name }) => name),
      targetInBaseline: beforeIds.includes("pastis"), targetInAugmented: afterIds.includes("pastis"),
    }];
  }));
}

export function summarize(prompts, businesses, answers, evidence = {}) {
  const indexes = Object.fromEntries(arms.map(arm => [arm, indexRows(answers[arm], prompts, arm)]));
  const measure = slots => {
    const rows = Object.fromEntries(arms.map(arm => [arm, slots.map(slot => indexes[arm].get(slot))]));
    const counts = Object.fromEntries(arms.map(arm => {
      const status = rows[arm].map(classify);
      const count = value => status.filter(s => s === value).length;
      return [arm, {
        expected: slots.length, scored: count("ok"), errors: count("error"),
        abstentions: count("no_answer"), missing: count("missing"),
      }];
    }));
    const paired = slots.filter((_, i) => arms.every(arm => scored(rows[arm][i])));
    const venues = Object.fromEntries(businesses.map(({ id }) => {
      const has = row => scored(row) && row.businesses_mentioned_in_order.includes(id);
      const mentions = Object.fromEntries(arms.map(arm => {
        const count = rows[arm].filter(has).length;
        return [arm, { count, probability: rate(count, counts[arm].scored) }];
      }));
      const matched = Object.fromEntries(arms.map(arm => [arm, paired.filter(slot => has(indexes[arm].get(slot))).length]));
      const baselineError = rate(Math.abs(matched.baseline - matched.audit), paired.length);
      const placesError = rate(Math.abs(matched.places - matched.audit), paired.length);
      return [id, {
        ...mentions, matchedCounts: matched, baselineAbsoluteError: baselineError, placesAbsoluteError: placesError,
        absoluteErrorChange: placesError === null ? null : placesError - baselineError,
      }];
    }));
    return { coverage: counts, matched: paired.length, venues };
  };
  const slotsFor = ({ id }) => runs.map(run => key(id, run));
  function referenceCoverage(prompt) {
    const evidenceRow = evidence[prompt.id];
    if (!evidenceRow) return null;
    const positive = [...new Set(slotsFor(prompt).flatMap(slot => {
      const row = indexes.audit.get(slot);
      return scored(row) ? row.businesses_mentioned_in_order : [];
    }))];
    const baselineFound = positive.filter(id => evidenceRow.baselineVenueIds.includes(id));
    const placesFound = positive.filter(id => baselineFound.includes(id) || evidenceRow.addedVenueIds.includes(id));
    return { auditVenueIds: positive, baselineFound, placesFound,
      baselineRate: rate(baselineFound.length, positive.length), placesRate: rate(placesFound.length, positive.length) };
  }
  const perPrompt = Object.fromEntries(prompts.map(prompt => [prompt.id, {
    ...measure(slotsFor(prompt)), referenceEvidenceCoverage: referenceCoverage(prompt),
  }]));
  const comparable = Object.values(perPrompt).filter(prompt => prompt.matched > 0);
  const acrossPrompts = Object.fromEntries(businesses.map(({ id }) => {
    function scoreArm(arm) {
      let absoluteError = 0;
      let brier = 0;
      for (const { matched, venues } of comparable) {
        const counts = venues[id].matchedCounts;
        const predicted = counts[arm] / matched;
        const observed = counts.audit / matched;
        absoluteError += Math.abs(predicted - observed);
        brier += observed * (1 - predicted) ** 2 + (1 - observed) * predicted ** 2;
      }
      return { meanAbsoluteError: rate(absoluteError, comparable.length), brier: rate(brier, comparable.length) };
    }
    return [id, { promptCount: comparable.length, baseline: scoreArm("baseline"), places: scoreArm("places") }];
  }));
  return { overall: measure(prompts.flatMap(slotsFor)), perPrompt, acrossPrompts };
}

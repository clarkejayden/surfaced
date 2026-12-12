// Score the released observations with the same scorer used by the simulator CLI.
import { readFile } from "node:fs/promises";
import { compareBaselines } from "../../../src/simulator/calibrate.ts";

const observations = JSON.parse(await readFile(new URL("observations.json", import.meta.url), "utf8"));
const target = "pastis";
const hasTarget = row => row.status === "ok" && row.businesses_mentioned_in_order.includes(target);
const positivePrompts = rows => new Set(rows.filter(hasTarget).map(row => row.prompt));

function evaluate(real, sim) {
  const comparison = compareBaselines(real, sim);
  const matched = comparison.cells.filter(cell => cell.matched).map(cell => cell.prompt);
  const scoped = rows => rows.filter(row => matched.includes(row.prompt));
  const google = scoped(real), model = scoped(sim);
  const positive = positivePrompts(google), predicted = positivePrompts(model);
  const counts = rows => ({ mentions: rows.filter(hasTarget).length, scored: rows.filter(row => row.status === "ok").length });
  const a = counts(google), b = counts(model);
  return {
    google: a, simulator: b,
    gap_pp: a.scored && b.scored ? 100 * (b.mentions / b.scored - a.mentions / a.scored) : null,
    pearson_across_named_businesses: comparison.pearson_r,
    matched_prompts: matched.length, requested_runs: sim.length,
    no_answer: comparison.coverage.comparison.no_answer, errors: comparison.coverage.comparison.error,
    google_positive_prompts: positive.size,
    positive_prompts_detected: [...positive].filter(id => predicted.has(id)).length,
    predicted_positive_prompts: predicted.size,
    matched_prompt_ids: matched,
  };
}

const report = {};
for (const [split, block] of Object.entries(observations)) {
  const rows = name => block[name].map(row => ({
    ...row, source: name === "google" ? "real" : "simulated", engine: "google_ai_mode",
  }));
  const real = rows("google"), conditional = rows("conditional"), organic = rows("organic");
  const a = evaluate(real, conditional), b = evaluate(real, organic);
  const commonIds = new Set(a.matched_prompt_ids.filter(id => b.matched_prompt_ids.includes(id)));
  const common = values => values.filter(row => commonIds.has(row.prompt));
  const allPositive = positivePrompts(real), predicted = positivePrompts(organic);
  report[split] = {
    google_all: { mentions: real.filter(hasTarget).length, scored: real.filter(row => row.status === "ok").length },
    conditional: a, organic: b,
    common_prompts: { conditional: evaluate(common(real), common(conditional)), organic: evaluate(common(real), common(organic)) },
    all_google_positive_prompts: allPositive.size,
    all_google_positive_prompts_detected_by_organic: [...allPositive].filter(id => predicted.has(id)).length,
    organic_prompts_with_editable_homepage: block.retrieval.filter(row => row.editable_homepage).length,
  };
}
process.stdout.write(JSON.stringify(report, null, 2) + "\n");

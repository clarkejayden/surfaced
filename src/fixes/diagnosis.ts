/**
 * Diagnosis experiments (2b): causal checks through the simulator. Each one
 * edits a single page in the frozen snapshot set and measures the mention-rate
 * change on the prompts whose context holds that page.
 *
 * - "diagnosis": why do competitors win? (remove a competitor's FAQ, add the
 *   business's missing hours)
 * - "what_if": changes the owner cannot make directly (being added to a cited
 *   best-of list). Always labelled as a what-if, never offered as a fix.
 * - "negative_control": an edit that should do nothing (a footer line). Gates
 *   every "real lift" claim.
 *
 * Only pages already in the frozen set can be edited (Kian's answer 2): if a
 * competitor's FAQ page was never cited, there is nothing to remove.
 */
import { DAYS, dayName, formatHours, type FactSheet } from "../accuracy/factsheet.js";
import { leadSentence } from "./strategies.js";
import { withEditedSnapshot } from "../simulator/simulate.js";
import type { Business, Prompt, SimulateFn, Snapshot, SnapshotSet } from "../shared/types.js";
import { estimateLift, runSet, type LiftEstimate, type PairedOptions } from "./lift.js";

export type ExperimentKind = "diagnosis" | "what_if" | "negative_control";

export interface Experiment {
  id: string;
  kind: ExperimentKind;
  label: string;
  edited_snapshot_id: string;
  set: SnapshotSet;
}

function requireInSet(set: SnapshotSet, snapshotId: string): Snapshot {
  const snap = set.snapshots[snapshotId];
  if (!snap) throw new Error(`Snapshot ${snapshotId} is not in set ${set.id}`);
  if (!Object.values(set.context).some((ids) => ids.includes(snapshotId))) {
    throw new Error(`Snapshot ${snapshotId} is not in any prompt's context, so editing it cannot change anything`);
  }
  return snap;
}

/** Prompts whose frozen context contains the page. */
export function promptsReading(set: SnapshotSet, snapshotId: string): string[] {
  return Object.entries(set.context)
    .filter(([, ids]) => ids.includes(snapshotId))
    .map(([p]) => p);
}

/** Remove a Markdown section (heading through the next heading of the same or higher level). */
export function removeSection(markdown: string, heading: RegExp): { markdown: string; removed: boolean } {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && heading.test(l.replace(/^#+\s*/, "")));
  if (start < 0) return { markdown, removed: false };
  const level = /^(#+)/.exec(lines[start]!)![1]!.length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#+)\s/.exec(lines[i]!);
    if (m && m[1]!.length <= level) {
      end = i;
      break;
    }
  }
  return { markdown: [...lines.slice(0, start), ...lines.slice(end)].join("\n"), removed: true };
}

export function removeCompetitorFaq(set: SnapshotSet, snapshotId: string, target: Business): Experiment {
  const snap = requireInSet(set, snapshotId);
  if (snap.business_id === target.id) throw new Error("removeCompetitorFaq edits a competitor's page, not the target's");
  const { markdown, removed } = removeSection(snap.markdown, /\b(faq|frequently asked|questions)\b/i);
  if (!removed) throw new Error(`No FAQ section found on ${snap.url}`);
  return {
    id: `remove_faq:${snapshotId}`,
    kind: "diagnosis",
    label: `Remove the FAQ from ${snap.url}`,
    edited_snapshot_id: snapshotId,
    set: withEditedSnapshot(set, snap, markdown, `${set.id}+remove_faq:${snapshotId}`),
  };
}

const HAS_HOURS = /\b(hours|open(?:ing)? (?:hours|times)|mon(?:day)?\b.*\d)/i;

export function addMissingHours(set: SnapshotSet, snapshotId: string, sheet: FactSheet): Experiment {
  const snap = requireInSet(set, snapshotId);
  if (sheet.type !== "restaurant_bar") throw new Error("addMissingHours applies to restaurants and bars only");
  if (snap.business_id !== sheet.business_id) throw new Error("addMissingHours edits the target's own page or listing");
  if (HAS_HOURS.test(snap.markdown)) throw new Error(`${snap.url} already lists hours`);
  const block = ["## Hours", "", ...DAYS.map((d) => `- ${dayName(d)}: ${formatHours(sheet.facts.hours[d])}`)].join("\n");
  return {
    id: `add_hours:${snapshotId}`,
    kind: "diagnosis",
    label: `Add opening hours to ${snap.url}`,
    edited_snapshot_id: snapshotId,
    set: withEditedSnapshot(set, snap, `${snap.markdown.trimEnd()}\n\n${block}\n`, `${set.id}+add_hours:${snapshotId}`),
  };
}

/** What if a cited best-of list included the business? Positive control and what-if only. */
export function whatIfListed(set: SnapshotSet, listicleId: string, sheet: FactSheet): Experiment {
  const snap = requireInSet(set, listicleId);
  if (snap.kind !== "listicle") throw new Error(`${snap.url} is not a best-of list`);
  const entry = `\n\n## ${sheet.name}\n\n${leadSentence(sheet)}\n`;
  return {
    id: `what_if_listed:${listicleId}`,
    kind: "what_if",
    label: `What if ${snap.url} listed ${sheet.name}? (not a fix: the owner cannot make this change)`,
    edited_snapshot_id: listicleId,
    set: withEditedSnapshot(set, snap, `${snap.markdown.trimEnd()}${entry}`, `${set.id}+what_if_listed:${listicleId}`),
  };
}

/** A footer edit that should do nothing. Its lift must stay near zero. */
export function footerControl(set: SnapshotSet, snapshotId: string): Experiment {
  const snap = requireInSet(set, snapshotId);
  return {
    id: `negative_control:${snapshotId}`,
    kind: "negative_control",
    label: `Footer edit on ${snap.url} (should do nothing)`,
    edited_snapshot_id: snapshotId,
    set: withEditedSnapshot(
      set,
      snap,
      `${snap.markdown.trimEnd()}\n\n---\nSite updated. All rights reserved.\n`,
      `${set.id}+negative_control:${snapshotId}`,
    ),
  };
}

/**
 * Run one experiment as a paired comparison on the prompts that read the edited
 * page. Diagnosis is about cause, not fix selection, so it uses both splits.
 */
export async function runExperiment(args: {
  simulate: SimulateFn;
  prompts: Prompt[];
  target: Business;
  baseline: SnapshotSet;
  experiment: Experiment;
  options: PairedOptions;
}): Promise<{ experiment: Omit<Experiment, "set">; lift: LiftEstimate }> {
  const { simulate, prompts, target, baseline, experiment, options } = args;
  const ids = new Set(promptsReading(baseline, experiment.edited_snapshot_id));
  const affected = prompts.filter((p) => ids.has(p.id));
  const [before, after] = await Promise.all([
    runSet(simulate, affected, baseline, options),
    runSet(simulate, affected, experiment.set, options),
  ]);
  const { set: _set, ...meta } = experiment;
  return {
    experiment: meta,
    lift: estimateLift(before, after, affected.map((p) => p.id), target, options.resamples ?? 2000, options.seed),
  };
}

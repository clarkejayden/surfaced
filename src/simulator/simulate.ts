/**
 * Simulator entry point: the interface between 2a (Kuljot, simulator engine) and
 * 2b (Jayden, fixes and accuracy). See SimulateFn in src/shared/types.ts.
 *
 * 2a implements this: for each prompt and each of `orders` shuffled source orders
 * (seeded, so before and after runs are paired), an LLM writes a cited answer from
 * the prompt's snapshots, and the answer is parsed into an AnswerRecord with
 * source "simulated". Approaches and open questions are in the planning doc under
 * "Simulating a changed page".
 *
 * 2b calls it twice, with the original and the edited SnapshotSet, and compares
 * the two with scoreVisibility() on holdout prompts.
 */
import type { SimulateFn, Snapshot, SnapshotSet } from "../shared/types.js";

export const simulate: SimulateFn = async () => {
  throw new Error("simulate: not implemented yet (workstream 2a)");
};

/** Deterministic shuffle so paired before/after runs see identical source orders. */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Copy a snapshot set with one page replaced: the counterfactual "after" set. */
export function withEditedSnapshot(set: SnapshotSet, original: Snapshot, markdown: string, newSetId: string): SnapshotSet {
  const edited: Snapshot = {
    ...original,
    id: `${original.id}~edit`,
    markdown,
    edited_from: original.id,
  };
  const context: SnapshotSet["context"] = {};
  for (const [promptId, ids] of Object.entries(set.context)) {
    context[promptId] = ids.map((id) => (id === original.id ? edited.id : id));
  }
  return { id: newSetId, context, snapshots: { ...set.snapshots, [edited.id]: edited } };
}

/**
 * Shared data shapes. Every workstream reads and writes these, so change them
 * only by team agreement.
 */

export type EngineId = "google_ai_mode" | "chatgpt";

/** Where an answer came from: a real engine, or the simulator. */
export type AnswerSource = "real" | "simulated";

/**
 * "ok": an answer was returned and parsed.
 * "error": the call failed. Not a measurement; never scored as a loss.
 * "no_answer": the engine returned no AI answer for this query.
 */
export type AnswerStatus = "ok" | "error" | "no_answer";

/** One prompt from prompts/prompts.json. */
export interface Prompt {
  id: string;
  text: string;
  intent: string;
  qualifier: string;
  phrasing: "short" | "conversational";
  split: "tuning" | "holdout";
  fast_mode: boolean;
}

/**
 * One AI answer. The six fields agreed at hour 0 come first (snake_case as
 * agreed); the rest are bookkeeping needed for scoring and caching.
 */
export interface AnswerRecord {
  prompt: string; // prompt id
  engine: EngineId;
  run: number; // 0-based repeat index
  businesses_mentioned_in_order: string[]; // canonical business ids, first mention order
  cited_urls: string[]; // verbatim, as returned
  raw_text: string;

  status: AnswerStatus;
  source: AnswerSource;
  created_at: string; // ISO timestamp
  /** Simulated answers only: which snapshot set produced this answer. */
  snapshot_set_id?: string;
  error?: string;
}

/** A business we track: the target or a competitor. */
export interface Business {
  id: string; // canonical id, e.g. "da_capo"
  name: string;
  aliases: string[]; // other names an answer might use, e.g. "Da Capo Ristorante"
  domains: string[]; // own sites, e.g. ["dacapony.com"]
}

export type SnapshotKind =
  | "own_site"
  | "yelp"
  | "google_business_profile"
  | "listicle"
  | "forum"
  | "publisher"
  | "other";

/** A frozen copy of one page, as clean text. Editable for "after" runs. */
export interface Snapshot {
  id: string;
  url: string;
  kind: SnapshotKind;
  business_id?: string; // set when the page is about one business
  fetched_at: string;
  markdown: string;
  /** Ordinary search evidence. Here fetched_at is the search capture time. */
  retrieval?:
    | {
        channel: "organic";
        rank: number;
        snippet: string;
        /** Present when the source page itself was fetched. */
        page?: { markdown: string; fetched_at?: string };
      }
    | { channel: "local_pack"; rank: number };
  /** Set on edited copies: the snapshot id this one was edited from. */
  edited_from?: string;
}

/** The pages the simulated AI reads for each prompt. */
export interface SnapshotSet {
  id: string;
  /** Prompt id -> snapshot ids in the context for that prompt. */
  context: Record<string, string[]>;
  snapshots: Record<string, Snapshot>;
}

export interface SimulateOptions {
  engine: EngineId;
  /** Shuffled source orders per prompt; the answer for each order is one run. */
  orders: number;
  /** Same seed before and after, so paired runs see the same orders. */
  seed: number;
}

/**
 * The interface between 2a (simulator engine) and 2b (fixes and accuracy).
 * Returns records in the same shape as the real audit, so the scoring script
 * and the dashboard work on both.
 */
export type SimulateFn = (
  prompts: Prompt[],
  snapshots: SnapshotSet,
  options: SimulateOptions,
) => Promise<AnswerRecord[]>;

/** Progress events streamed to the dashboard during a live run. */
export interface ProgressEvent {
  run_id: string;
  step: "scrape" | "audit" | "diagnose" | "simulate" | "accuracy" | "done" | "error";
  message: string; // shown to the owner, e.g. "7 sources found"
  at: string;
  data?: unknown;
}

export type AccuracyLabel =
  | "correct"
  | "wrong"
  | "outdated"
  | "conflated"
  | "missing_or_hedged";

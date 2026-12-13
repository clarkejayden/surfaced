/**
 * What the owner dashboard reads (workstream 3). One JSON document per
 * business, built by `buildDashboard()` from the audit, plus optional sections
 * that 2a (simulator) and 2b (accuracy and fixes) fill in once connected.
 * Kian owns this shape; it only reads the shared types.
 */
import type { FactSheetDraft } from "../accuracy/factsheet.js";
import type { EngineId } from "../shared/types.js";
import type { CustomGrid, ProfileId } from "./profiles.js";
import type { CompetitorMap } from "./geo.js";

export interface Count {
  count: number;
  of: number;
  rate: number | null;
}

export interface DashboardData {
  /** "sample" = made-up data for building and the fallback; never shown as a real business. */
  source: "live" | "cached" | "sample";
  generated_at: string;
  simulation_input?: string;
  simulation_unavailable?: string;
  mode: "fast" | "full";
  area: string;
  /** Which kind of check this was (restaurant, experience, quad); re-checks and weekly checks reuse it. */
  profile?: ProfileId;
  /** The questions and area written for this business, so a re-check asks the same ones. */
  grid?: CustomGrid;
  /** The business and nearby rivals on a map, when their addresses could be placed. */
  map?: CompetitorMap;

  business: {
    id: string;
    name: string;
    category?: string;
    address?: string;
    website?: string;
    rating?: number;
    reviews?: number;
  };

  visibility: {
    headline_text: string;
    mention: Count;
    citation: Count;
    average_rank: number | null;
    share_of_voice: Count;
    by_engine: Partial<Record<EngineId, Count>>;
    prompts: number;
    runs_per_prompt: number;
    engines: EngineId[];
    rows: { total: number; scored: number; error: number; no_answer: number };
  };

  /** Every business named, most-named first, the target included. */
  ladder: Array<{ business_id: string; name: string; is_target: boolean } & Count>;

  /** Mention rate per customer intent, e.g. date night vs late night. */
  by_intent: Array<{ intent: string; label: string } & Count>;

  /** Per prompt: how often the target and the top competitor were named. */
  prompts: Array<{
    id: string;
    text: string;
    intent: string;
    split: "tuning" | "holdout";
    target: Count;
    winner?: { business_id: string; name: string; count: number };
  }>;

  /** Plain-language reasons competitors are recommended instead, with evidence. */
  insights: Insight[];

  /** Example answers, target-naming first, for "What AI says about you". */
  answers: AnswerView[];

  /** 2b: the facts the owner confirms. */
  facts?: FactView[];
  /** Pre-filled facts awaiting the owner's confirmation (no confirmed facts yet). */
  fact_draft?: FactSheetDraft;
  /** The owner confirmed every fact in Surfaced. */
  facts_by_owner?: boolean;
  /** 2b: accuracy pillar, never mixed into visibility. */
  accuracy?: {
    headline_text: string;
    correct: number;
    measured: number;
    items: Array<{
      question_id: string;
      label_text: string;
      label: "correct" | "wrong" | "outdated" | "conflated" | "missing_or_hedged";
      said?: string | null;
      truth: string;
      evidence?: { url: string; paragraph: string };
    }>;
  };
  /** 2b and 2a: fixes tested in the simulator. */
  fixes?: FixView[];
  /** 2a and 2b: the before-and-after on held-out prompts (predicted). */
  simulation?: {
    before: Count;
    after: Count;
    fix_id: string;
    lift_points: number;
    range: [number, number];
    held_out_prompts: number;
    real: boolean;
  };
}

export interface Insight {
  kind: "never_named" | "top_rival" | "cited_lists" | "own_site" | "engine_gap";
  title: string;
  why: string;
  action?: string;
  evidence?: Array<{ url: string; title?: string; quote?: string }>;
}

export interface AnswerView {
  prompt_id: string;
  prompt: string;
  engine: EngineId;
  run: number;
  text: string;
  named_target: boolean;
  named: string[];
  citations: Array<{ url: string; title?: string; snippet?: string }>;
  /** AI Mode place cards shown with the answer, in order (their names may not be in the text). */
  places?: string[];
}

export interface FactView {
  key: string;
  label: string;
  value: string;
  sources: Array<{ source: string; value: string; url?: string }>;
  disagree: boolean;
}

export interface FixView {
  id: string;
  title: string;
  why: string;
  where: string;
  text: string;
  /** Predicted, from the simulator: points of mention rate on held-out prompts. */
  lift_points?: number;
  range?: [number, number];
  real?: boolean;
  /** Labelled what-if, not something the owner can do directly. */
  what_if?: boolean;
}

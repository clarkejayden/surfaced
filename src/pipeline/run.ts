/**
 * Live onboarding, end to end: find the business, read its site, ask the
 * engines, parse, score and build the dashboard, streaming plain-language
 * progress for the live check screen. Fast mode: 10 prompts, AI Mode only,
 * one run each, so it finishes in about a minute of engine time.
 */
import { exportAudit } from "./export.js";
import grid from "../../prompts/prompts.json" with { type: "json" };
import { engineAvailable, type AreaSpec } from "../engines/index.js";
import { byFastMode, loadPrompts } from "../shared/prompts.js";
import type { EngineId, ProgressEvent } from "../shared/types.js";
import { collectAnswers, discoverBusinesses, mentionsWithPlaces, parseAnswers } from "./audit.js";
import { buildDashboard, ENGINE_LABELS } from "./build.js";
import type { DashboardData } from "./dashboard.js";
import { onboardBusiness, snapshotOwnSite } from "./onboard.js";
import { Roster } from "./roster.js";

export type Emit = (step: ProgressEvent["step"], message: string, data?: unknown) => void;

export interface RunOptions {
  business: string;
  website?: string;
  mode?: "fast" | "full";
  emit?: Emit;
}

export class NoEnginesError extends Error {
  constructor() {
    super("No engine keys set: add STRING_API_KEY (Google AI Mode) or OPENAI_API_KEY (ChatGPT)");
  }
}

interface GridArea {
  short: string;
  api_location: string;
  api_coordinates: { latitude: number; longitude: number; radius_m?: number };
}

export async function loadArea(): Promise<AreaSpec & { label: string }> {
  const a = (grid as unknown as { area: GridArea }).area;
  return {
    label: a.short.replace(/^in\s+/, ""),
    location: a.api_location,
    coordinates: { latitude: a.api_coordinates.latitude, longitude: a.api_coordinates.longitude, radius: a.api_coordinates.radius_m },
  };
}

export function pickEngines(mode: "fast" | "full"): EngineId[] {
  const available = (["google_ai_mode", "chatgpt"] as EngineId[]).filter(engineAvailable);
  return mode === "fast" ? available.slice(0, 1) : available;
}

export async function runOnboarding(opts: RunOptions): Promise<DashboardData> {
  const emit: Emit = opts.emit ?? (() => {});
  const mode = opts.mode ?? "fast";
  const engines = pickEngines(mode);
  if (!engines.length) throw new NoEnginesError();

  const area = await loadArea();
  const all = await loadPrompts();
  const prompts = mode === "fast" ? all.filter(byFastMode) : all;
  const runs = mode === "fast" ? Number(process.env.FAST_RUNS ?? 1) : 3;

  emit("scrape", `Looking up ${opts.business} near ${area.label}…`);
  const onboarded = await onboardBusiness(opts.business, area, { website: opts.website });
  const { business, place, competitors } = onboarded;
  emit(
    "scrape",
    place
      ? `Found ${business.name}${place.address ? ` at ${place.address}` : ""}${place.rating ? `, rated ${place.rating}` : ""}`
      : `Couldn't find ${opts.business} on Google Maps; carrying on with the name you gave`,
    { business },
  );
  emit("scrape", `${competitors.length} places nearby compete for the same customers`);

  const site = business.domains[0] ? `https://${business.domains[0]}` : undefined;
  if (site) {
    try {
      const snap = await snapshotOwnSite(business, site);
      const words = snap ? snap.markdown.split(/\s+/).length : 0;
      emit("scrape", snap ? `Read your website (${words.toLocaleString("en-US")} words)` : "Your website didn't load for us");
    } catch {
      emit("scrape", "Your website didn't load for us");
    }
  }

  const roster = new Roster(business, competitors);
  const total = prompts.length * engines.length * runs;
  emit("audit", `Asking ${engines.map((e) => ENGINE_LABELS[e]).join(" and ")} ${total} questions customers ask…`, { total });
  const answers = await collectAnswers({
    prompts,
    engines,
    runs,
    area,
    concurrency: Number(process.env.AUDIT_CONCURRENCY ?? 10),
    onAnswer: (a, done, of) => {
      if (!a.ok) {
        emit("audit", `${ENGINE_LABELS[a.engine]} didn't answer “${a.query}” (${done}/${of})`);
        return;
      }
      discoverBusinesses([a], roster);
      const named = mentionsWithPlaces(a, roster);
      const you = named.includes(business.id);
      const others = named.filter((id) => id !== business.id).length;
      emit(
        "audit",
        `${ENGINE_LABELS[a.engine]}: “${a.query}” → ${you ? "named you" : `named ${others} other place${others === 1 ? "" : "s"}, not you`} (${done}/${of})`,
        { prompt_id: a.prompt_id, engine: a.engine, named_target: you },
      );
    },
  });

  const records = parseAnswers(answers, roster);
  await exportAudit({ roster, prompts, records, answers, area }).catch(() => undefined);
  const data = buildDashboard({
    roster,
    prompts,
    records,
    answers,
    engines,
    runs,
    mode,
    area: area.label,
    source: process.env.CACHE_ONLY === "1" ? "cached" : "live",
    place: place && { category: place.category, address: place.address, rating: place.rating, reviews: place.reviews },
  });
  emit("audit", data.visibility.headline_text);
  emit("done", "Your results are ready", { business_id: business.id });
  return data;
}

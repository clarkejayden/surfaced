/**
 * Live onboarding, end to end: find the business, read its site, ask the
 * engines, parse, score and build the dashboard, streaming plain-language
 * progress for the live check screen. Fast mode: 10 prompts, AI Mode only,
 * one run each, so it finishes in about a minute of engine time.
 */
import { makeSimulationInput, saveSimulationInput } from "./simulation-input.js";
import { batchKey, type AuditBatch } from "./audit-store.js";
import { auditFiles, exportAudit } from "./export.js";
import { summarizeAccuracy } from "../accuracy/score.js";
import { checkFacts, factsFor, factActivity } from "./facts-live.js";
import { attach2b, confirmedHomepageFixes } from "./twob.js";
import { draftForBusiness } from "../accuracy/draft-live.js";
import { engineAvailable, type AreaSpec } from "../engines/index.js";
import { byFastMode } from "../shared/prompts.js";
import { PROFILES, profileFor, withGrid, type CustomGrid, type GridArea, type ProfileId } from "./profiles.js";
import type { EngineId, ProgressEvent } from "../shared/types.js";
import { collectAnswers, discoverBusinesses, mentionsWithPlaces, parseAnswers } from "./audit.js";
import { buildDashboard, ENGINE_LABELS } from "./build.js";
import type { DashboardData } from "./dashboard.js";
import { answerActivity, type Activity } from "./activity.js";
import { screenshotPage } from "../engines/string.js";
import { onboardBusiness, snapshotOwnSite, type OnboardedBusiness } from "./onboard.js";
import { Roster, slugId } from "./roster.js";
import { cityOf, competitorMap, withAiPicks, type CompetitorMap } from "./geo.js";
import { googleListing } from "../engines/google-places.js";
import { identifyBusiness, type Question } from "./identify.js";

export type Emit = (step: ProgressEvent["step"], message: string, data?: unknown) => void;

export interface RunOptions {
  business: string;
  website?: string;
  /** Which business type and prompt grid to run. Default: "quad" when the name typed is Quad's, else "restaurant". */
  profile?: ProfileId;
  /** The business's own questions and area (from the agent, kept on its report and watch). */
  grid?: CustomGrid;
  mode?: "fast" | "full";
  emit?: Emit;
  /** A re-check: ask the engines fresh instead of replaying cached answers, so a change can show up. */
  fresh?: boolean;
  /**
   * Asks the owner a question inside the live check and waits for the answer.
   * When given, a new check (no profile yet) starts by identifying the business
   * (src/pipeline/identify.ts); re-checks already know it and skip that.
   */
  ask?: (q: Question) => Promise<string>;
  /** Called with the finished audit, to keep it (the server saves it for `npm run sync-audits`). */
  onBatch?: (batch: AuditBatch) => Promise<void>;
}

export class NoEnginesError extends Error {
  constructor() {
    super("No engine keys set: add STRING_API_KEY or STRING_KEY_VIA_PROXY=1 (Google AI Mode), or OPENAI_API_KEY (ChatGPT)");
  }
}

export async function loadArea(area: GridArea = PROFILES.restaurant.area): Promise<AreaSpec & { label: string }> {
  const a = area;
  return {
    label: a.short.replace(/^(in|at)\s+/, ""),
    location: a.api_location,
    coordinates: { latitude: a.api_coordinates.latitude, longitude: a.api_coordinates.longitude, radius: a.api_coordinates.radius_m },
  };
}

export function pickEngines(mode: "fast" | "full"): EngineId[] {
  const available = (["google_ai_mode", "chatgpt"] as EngineId[]).filter(engineAvailable);
  return mode === "fast" ? available.slice(0, 1) : available;
}

/** The questions saved for a business (on its weekly watch), by any of the names it goes by. */
export async function savedGrid(names: string[], lookup?: (id: string) => Promise<{ grid?: CustomGrid } | null>): Promise<CustomGrid | undefined> {
  const get = lookup ?? (async (id: string) => (await import("./watch.js")).getWatch(id));
  for (const id of [...new Set(names.filter(Boolean).map(slugId))]) {
    const w = await get(id).catch(() => null);
    if (w?.grid) return w.grid;
  }
  return undefined;
}

export async function runOnboarding(opts: RunOptions): Promise<DashboardData> {
  const emit: Emit = opts.emit ?? (() => {});
  const act = (step: ProgressEvent["step"], message: string, activity: Activity) => emit(step, message, activity);
  const mode = opts.mode ?? "fast";
  const engines = pickEngines(mode);
  if (!engines.length) throw new NoEnginesError();

  let typed = { business: opts.business, website: opts.website, profile: opts.profile, grid: opts.grid };
  if (opts.ask && !opts.profile && !profileFor(opts.business).business) {
    const id = await identifyBusiness({ business: opts.business, website: opts.website }, { note: (m, a) => emit("scrape", m, a), ask: opts.ask });
    // A business checked before keeps its questions, so this check compares with the last ones
    // (history and alerts only compare checks that asked the same questions).
    const saved = await savedGrid([id.business, opts.business]);
    const grid = saved ?? id.grid;
    typed = { business: id.business, website: id.website, profile: id.profile, grid };
    if (grid) {
      emit("scrape", saved ? `Asking the same ${grid.prompts.length} questions as your earlier checks` : `Wrote ${grid.prompts.length} questions guests ask ${grid.area.short}`, {
        kind: "questions",
        area: grid.area.short.replace(/^in\s+/, ""),
        items: grid.prompts.map((p) => p.text),
        reused: !!saved,
      } satisfies Activity);
    }
  }
  const profile = withGrid(profileFor(typed.business, typed.profile), typed.grid);
  const area = await loadArea(profile.area);
  const all = profile.prompts;
  const prompts = mode === "fast" ? all.filter(byFastMode) : all;
  const runs = mode === "fast" ? Number(process.env.FAST_RUNS ?? 1) : 3;

  let onboarded: OnboardedBusiness;
  if (profile.business) {
    onboarded = { business: profile.business, competitors: [] };
    act("scrape", `Checking ${profile.business.name} (${profile.business.domains[0] ?? "no website"}) for people at ${area.label}`, {
      kind: "found",
      name: profile.business.name,
    });
    emit("scrape", "Rivals come from whoever the AI answers name");
  } else {
    emit("scrape", `Looking up ${typed.business} near ${area.label}…`);
    onboarded = await onboardBusiness(typed.business, area, { website: typed.website, competitorQueries: profile.competitorQueries });
  }
  const { business, place, competitors } = onboarded;
  if (!profile.business) {
    emit(
      "scrape",
      place
        ? `Found ${business.name}${place.address ? ` at ${place.address}` : ""}${place.rating ? `, rated ${place.rating}` : ""}`
        : `Couldn't find ${typed.business} on Google Maps; carrying on with the name you gave`,
      { kind: "found", name: business.name, address: place?.address, rating: place?.rating, reviews: place?.reviews, category: place?.category, business } as Activity,
    );
    act("scrape", `${competitors.length} places nearby compete for the same customers`, {
      kind: "rivals",
      names: competitors.slice(0, 6).map((c) => c.name),
      total: competitors.length,
    });
  }
  // Google reviews and photos (Places API, when a key is set): beside the check, like the map.
  if (!profile.business && place) {
    void googleListing(place.name, place.address)
      .then((g) => {
        if (!g) return;
        if (g.reviews.length) act("scrape", `Read ${g.reviews.length} of your Google reviews`, { kind: "reviews", rating: g.rating, count: g.reviews_count, maps_url: g.maps_url, reviews: g.reviews });
        if (g.photos.length) act("scrape", `Looked at ${g.photos.length} of your photos on Google`, { kind: "photos", urls: g.photos });
      })
      .catch(() => undefined);
  }
  // The map runs beside the check: rivals drop onto it as their addresses are placed. It never holds the run up.
  const mapDone: Promise<CompetitorMap | undefined> = profile.business
    ? Promise.resolve(undefined)
    : competitorMap(place, onboarded.rivalPlaces ?? [])
        .then((m) => {
          if (m.you || m.rivals.length) act("scrape", `${m.rivals.length} rivals on the map around you`, { kind: "map", ...m });
          return m;
        })
        .catch(() => undefined);

  // The page the owner gave (e.g. a location page), else the domain's homepage.
  const w = typed.website?.trim();
  const given = w ? (/^https?:\/\//.test(w) ? w : `https://${w}`) : undefined;
  const site = given ?? (business.domains[0] ? `https://${business.domains[0]}` : undefined);
  // The screenshot is evidence for the feed only: it runs beside the audit and
  // never holds the run up (it is dropped if it isn't back by the end).
  const shot = site
    ? screenshotPage(site)
        .then((image) => image && act("scrape", "Here's your homepage as a guest sees it", { kind: "screenshot", url: site, image }))
        .catch(() => undefined)
    : undefined;
  let siteText: Awaited<ReturnType<typeof snapshotOwnSite>>;
  if (site) {
    try {
      const snap = await snapshotOwnSite(business, site);
      siteText = snap;
      const words = snap ? snap.markdown.split(/\s+/).length : 0;
      act("scrape", snap ? `Read your website (${words.toLocaleString("en-US")} words)` : "Your website didn't load for us", {
        kind: "page",
        url: site,
        ok: !!snap,
        words: snap ? words : undefined,
      });
    } catch {
      act("scrape", "Your website didn't load for us", { kind: "page", url: site, ok: false });
    }
  }

  const roster = new Roster(business, competitors);
  const total = prompts.length * engines.length * runs;
  act("audit", `Asking ${engines.map((e) => ENGINE_LABELS[e]).join(" and ")} ${total} questions customers ask…`, { kind: "plan", total, engines });
  // Fact checks run beside the audit: each wrong fact reaches the feed as soon
  // as its answer is scored. Only against facts the owner has confirmed.
  const facts = await factsFor(business.id);
  const factsDone = facts
    ? checkFacts({
        facts,
        engine: engines[0]!,
        area,
        onResult: (q, question, r) => {
          if (r.skipped) return;
          const a = factActivity(q, question, r);
          if (a.kind !== "fact") return;
          act(
            "accuracy",
            r.label === "correct" ? `AI has your ${a.fact.toLowerCase()} right` : `AI gets your ${a.fact.toLowerCase()} wrong: ${r.extracted ?? "unsure"}, actually ${r.expected}`,
            a,
          );
        },
      }).catch(() => [])
    : Promise.resolve([]);
  if (!facts && profile.id === "restaurant") emit("accuracy", "We'll check what AI says about your hours, prices and details once you confirm them");
  const answers = await collectAnswers({
    prompts,
    engines,
    runs,
    area,
    concurrency: Number(process.env.AUDIT_CONCURRENCY ?? 10),
    asOf: opts.fresh ? new Date().toISOString() : undefined,
    onAnswer: (a, done, of) => {
      if (!a.ok) {
        act("audit", `${ENGINE_LABELS[a.engine]} didn't answer “${a.query}” (${done}/${of})`, { kind: "missed", engine: a.engine, query: a.query, done, of });
        return;
      }
      discoverBusinesses([a], roster);
      const named = mentionsWithPlaces(a, roster);
      const you = named.includes(business.id);
      const others = named.filter((id) => id !== business.id).length;
      emit(
        "audit",
        `${ENGINE_LABELS[a.engine]}: “${a.query}” → ${you ? "named you" : `named ${others} other place${others === 1 ? "" : "s"}, not you`} (${done}/${of})`,
        {
          prompt_id: a.prompt_id,
          ...answerActivity({
            engine: a.engine,
            query: a.query,
            text: a.text,
            citations: a.citations,
            named: named.map((id) => roster.get(id)?.name ?? id),
            target: business.name,
            done,
            of,
          }),
        },
      );
    },
  });

  const records = parseAnswers(answers, roster);
  const input = { roster, prompts, records, answers, area };
  const files = auditFiles(input);
  await exportAudit(input, files).catch(() => undefined);
  const factResults = await factsDone;
  if (opts.onBatch) {
    const created_at = new Date().toISOString();
    await opts
      .onBatch({
        key: batchKey(business.id, created_at),
        business_id: business.id,
        business_name: business.name,
        created_at,
        area: area.label,
        mode,
        engines,
        runs,
        counts: {
          answers: answers.length,
          ok: answers.filter((a) => a.ok).length,
          errors: answers.filter((a) => !a.ok).length,
          named_target: records.filter((r) => r.businesses_mentioned_in_order.includes(business.id)).length,
        },
        files,
        // What AI said about the business's own facts, for monitoring's wrong-fact alerts.
        facts: factResults
          .filter((r) => !r.skipped)
          .map((r) => ({ question_id: r.question_id, label: r.label, said: r.extracted, truth: r.expected })),
      })
      .catch((err) => console.error("[audits] couldn't save the batch:", err instanceof Error ? err.message : err));
  }
  let data = buildDashboard({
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
  if (siteText) {
    try {
      data.simulation_input = await saveSimulationInput(makeSimulationInput(business, roster.all(), prompts, siteText, onboarded.rivalPlaces ?? []));
    } catch (err) {
      console.error("[simulation] Could not save the audit inputs", err);
      data.simulation_unavailable = "The audit finished, but its simulation inputs could not be saved. Run a new check to try again.";
    }
  } else {
    data.simulation_unavailable = "To test an edit, run a new check with a readable business website.";
  }
  data.profile = profile.id;
  const map = await Promise.race([mapDone, new Promise<undefined>((r) => setTimeout(() => r(undefined), 1500))]);
  if (map && (map.you || map.rivals.length)) data.map = map;
  // The places AI names go on the map too (from the address on AI's own place card), so the map shows who's taking your customers.
  if (data.map) {
    const fold = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const cards = new Map<string, string>();
    for (const a of answers) if (a.ok) for (const p of a.places) if (p.address && !cards.has(fold(p.name))) cards.set(fold(p.name), p.address);
    const picks = data.ladder
      .filter((l) => !l.is_target && l.count > 0)
      .slice(0, 8)
      .map((l) => ({ name: l.name, address: cards.get(fold(l.name)) }));
    const base = data.map;
    data.map = await Promise.race([withAiPicks(base, picks, cityOf(place?.address)).catch(() => base), new Promise<CompetitorMap>((r) => setTimeout(() => r(base), 6000))]);
  }
  if (typed.grid) data.grid = typed.grid;
  if (facts) {
    data = attach2b(data, { draft: facts.draft, sheet: facts.sheet, unverified: facts.unverified, accuracy: summarizeAccuracy(factResults) });
    if (facts.by_owner) {
      data.facts_by_owner = true;
      data.fixes = confirmedHomepageFixes(facts.sheet, data.accuracy) ?? data.fixes;
    }
  } else if (profile.id === "restaurant") {
    // No confirmed facts yet: pre-fill them from the listing and website for the owner to confirm.
    // The fact sheet (hours, price, reservations, menu…) is a restaurant's; other kinds don't get one yet.
    data.fact_draft = draftForBusiness({ id: business.id, name: business.name, website: site }, area.label, { place, site: siteText });
  }
  await Promise.race([shot, new Promise((r) => setTimeout(r, 1500))]);
  emit("audit", data.visibility.headline_text);
  emit("done", "Your results are ready", { business_id: business.id });
  return data;
}

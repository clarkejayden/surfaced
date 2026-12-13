import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findMentions, normalize, simulatedMentions } from "../scoring/match.js";
import type { AnswerRecord, Business, EngineId, SimulateFn, Snapshot, SnapshotSet } from "../shared/types.js";
import { modelGenerator, type Generator, type GeneratorRequest } from "./generate.js";
import { editOrganicSnapshots, observationId } from "./organic.js";
import { recommendationLabels, recommendedBusinesses } from "./recommendations.js";
import { resultFor } from "./results-cache.js";

const defaultCache = fileURLToPath(new URL("../../cache/raw/simulated/", import.meta.url));
const foldWhitespace = (text: string) => text.replace(/\s+/g, " ").trim();

interface SimulatorConfig {
  businesses: Business[];
  generators?: Partial<Record<EngineId, Generator>>;
  cacheDir?: string;
  /** Add these sources after the shuffled shared evidence, in their input order. */
  appendedSourceIds?: ReadonlySet<string>;
}

function registry(value: unknown): Business[] {
  const isBusiness = (b: Partial<Business> | null): b is Business =>
    !!b && typeof b.id === "string" && !!b.id.trim() &&
    typeof b.name === "string" && !!b.name.trim() &&
    Array.isArray(b.aliases) && b.aliases.every((a) => typeof a === "string") &&
    Array.isArray(b.domains) && b.domains.every((d) => typeof d === "string");

  if (!Array.isArray(value) || !value.length || !value.every(isBusiness)) {
    throw new Error("Simulator requires a non-empty canonical Business[] registry (id, name, aliases, domains)");
  }
  if (new Set(value.map(({ id }) => id)).size !== value.length) {
    throw new Error("Simulator Business registry contains duplicate ids");
  }
  return structuredClone(value);
}

interface GeneratedAnswer {
  raw_text: string;
  cited_urls: string[];
  created_at: string;
}

function render(value: unknown, { sources }: GeneratorRequest): GeneratedAnswer {
  const recommendations = (value as { recommendations?: unknown } | null)?.recommendations;
  if (!Array.isArray(recommendations) || recommendations.length > 5) {
    throw new Error("Invalid simulator generator response: expected up to five recommendations");
  }
  const cited_urls: string[] = [];
  const used = new Set<string>();
  const lines = recommendations.map((recommendation) => {
    const { name, source, excerpt } = recommendation ?? {};
    const page = Number.isInteger(source) && source > 0 ? sources[source - 1] : undefined;
    const label = typeof name === "string" ? foldWhitespace(name) : "";
    const quote = typeof excerpt === "string" ? foldWhitespace(excerpt) : "";
    const supported = page && label && label.length <= 180 && findMentions(page.markdown, [
      { id: "candidate", name: label, aliases: [], domains: [] },
    ]).length > 0;
    if (!page || !supported || !quote || !foldWhitespace(page.markdown).includes(quote) || used.has(normalize(label))) {
      throw new Error("Invalid simulator recommendation: expected a supported business, frozen source and verbatim excerpt");
    }
    used.add(normalize(label));
    if (!cited_urls.includes(page.url)) cited_urls.push(page.url);
    return `${label} — “${quote}” [${cited_urls.indexOf(page.url) + 1}]`;
  });
  return { raw_text: lines.join("\n"), cited_urls, created_at: new Date().toISOString() };
}

async function loadRegistry(): Promise<Business[]> {
  const path = process.env.SIMULATOR_BUSINESSES_FILE?.trim();
  if (!path) throw new Error("Set SIMULATOR_BUSINESSES_FILE to a JSON file containing the canonical Business[] registry");
  let value: unknown;
  try {
    value = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new Error("Could not read SIMULATOR_BUSINESSES_FILE as JSON for the canonical Business registry");
  }
  return registry(value);
}

function buildSimulator(
  getBusinesses: () => Promise<Business[]>,
  { generators, cacheDir, appendedSourceIds }: Omit<SimulatorConfig, "businesses"> = {},
): SimulateFn {
  return async (prompts, set, { engine, orders, seed, runs }) => {
    if (!Number.isSafeInteger(orders) || orders < 1 || !Number.isSafeInteger(seed)) {
      throw new Error("Simulator requires positive integer orders and an integer seed");
    }
    const indices = runs ?? Array.from({ length: orders }, (_, i) => i);
    if (indices.some(i => !Number.isSafeInteger(i) || i < 0 || i >= orders) || new Set(indices).size !== indices.length) {
      throw new Error("Invalid simulator run indices");
    }
    const hasPages = prompts.some(p => {
      if (!set.organic) return Object.hasOwn(set.context, p.id) && set.context[p.id]!.length > 0;
      return indices.some(i => {
        const slot = set.organic!.slots[p.id]?.[i];
        return slot && set.context[slot.observation]?.length;
      });
    });
    const businesses = hasPages ? await getBusinesses() : [];
    const generator = generators?.[engine] ?? modelGenerator(engine);
    const directory = resolve(cacheDir ?? process.env.SIMULATOR_CACHE_DIR ?? defaultCache);
    const cacheOnly = process.env.CACHE_ONLY === "1";
    const jobs = prompts.flatMap(prompt => {
      return indices.map(async (run): Promise<AnswerRecord> => {
        const record: AnswerRecord = {
          prompt: prompt.id, run, engine, source: "simulated", snapshot_set_id: set.id,
          status: "no_answer", businesses_mentioned_in_order: [], cited_urls: [], raw_text: "",
          created_at: new Date().toISOString(),
        };
        try {
          const slot = set.organic?.slots[prompt.id]?.[run];
          if (set.organic) record.organic_retrieval = { observation: slot?.observation, status: slot?.status ?? "missing" };
          if (set.organic && (!slot || slot.query !== prompt.text ||
              slot.observation !== observationId(set.organic.batch, prompt.id, prompt.text, set.organic.where, run) ||
              !["partial", "ok"].includes(slot.status) || !Object.hasOwn(set.context, slot.observation))) {
            throw new Error(`Organic retrieval ${slot?.status ?? "missing"} or mismatched observation`);
          }
          const contextKey = slot?.observation ?? prompt.id;
          const ids = Object.hasOwn(set.context, contextKey) ? set.context[contextKey]! : [];
          if (!ids.length) return record;
          // Position-based shuffle with a seed independent of snapshot IDs/content.
          const orderSeed = createHash("sha256").update(JSON.stringify([seed, prompt.id, run])).digest().readUInt32BE();
          const ordered = appendedSourceIds
            ? [...seededShuffle(ids.filter(id => !appendedSourceIds.has(id)), orderSeed),
              ...ids.filter(id => appendedSourceIds.has(id))]
            : seededShuffle(ids, orderSeed);
          const pages = ordered.map((id) => {
            if (!Object.hasOwn(set.snapshots, id)) throw new Error(`Missing frozen snapshot "${id}" for prompt "${prompt.id}"`);
            const page = set.snapshots[id]!;
            if (slot && page.observation !== slot.observation) throw new Error("Snapshot belongs to a different search observation");
            const url = new URL(page.url);
            if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) {
              throw new Error(`Invalid public URL on frozen snapshot "${id}"`);
            }
            return page;
          });
          if (pages.every(({ markdown }) => !markdown.trim())) return record;

          const request: GeneratorRequest = {
            prompt: prompt.text, run, seed: orderSeed,
            sources: pages.map(({ url, markdown }) => ({ url, markdown })),
          };
          const key = createHash("sha256").update(JSON.stringify(["open-names-v1", engine, generator.id, prompt.id, request])).digest("hex");
          const answer = await resultFor(directory, key, cacheOnly, async () =>
            render(await generator.generate(request), request)) as GeneratedAnswer;
          return {
            ...record, ...answer,
            status: answer.raw_text ? "ok" : "no_answer",
            businesses_mentioned_in_order: slot ? [...new Set(recommendationLabels(answer.raw_text, answer.cited_urls)
              .flatMap(({ name, url, excerpt }) => {
                const cited = pages.find(p => p.url === url && foldWhitespace(p.markdown).includes(excerpt));
                if (!cited) throw new Error("Missing cited evidence for recommendation");
                return recommendedBusinesses(name, url, cited.markdown, businesses);
              }))] : simulatedMentions(answer.raw_text, answer.cited_urls, businesses),
          };
        } catch (error) {
          return { ...record, status: "error", error: error instanceof Error ? error.message : "Simulator generation failed" };
        }
      });
    });
    return Promise.all(jobs);
  };
}

/** Bind the same canonical registry used by the real audit and shared scoring. */
export function createSimulator({ businesses, ...config }: SimulatorConfig): SimulateFn {
  const validated = registry(businesses);
  return buildSimulator(async () => validated, config);
}

/** Environment-configured SimulateFn for callers that do not inject dependencies. */
export const simulate: SimulateFn = buildSimulator(loadRegistry);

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
  if (set.organic || original.retrieval || (Object.hasOwn(set.snapshots, original.id) && set.snapshots[original.id]?.retrieval)) {
    return editOrganicSnapshots(set, original, markdown, newSetId);
  }
  const edited: Snapshot = {
    ...original,
    id: `${original.id}~edit`,
    markdown,
    edited_from: original.id,
  };
  const context = Object.fromEntries(Object.entries(set.context).map(([promptId, ids]) => [
    promptId, ids.map((id) => (id === original.id ? edited.id : id)),
  ]));
  return { id: newSetId, context, snapshots: { ...set.snapshots, [edited.id]: edited } };
}

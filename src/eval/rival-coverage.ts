/**
 * Which pages on a business's "where to get mentioned" list already name its rivals.
 *
 *   NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/rival-coverage.ts <export-dir>
 *
 * Reads <export-dir>/2b/mentions.json (from mentions-list.ts), reads each page through
 * String (cached under cache/raw/), and checks its visible text with the shared name
 * matcher against the export's roster, counting a name only where it's written as one
 * (capitalised: "catch your attention" isn't Catch). "Regular" rivals are those real AI names in at least 5% of the
 * audit's scored answers (real.json). A page that names regular rivals but not the
 * target is a gap: AI reads it, and it already recommends someone else.
 * Writes <export-dir>/2b/rival-coverage.json and prints the gaps.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cached } from "../cache/cache.js";
import { fetchMarkdown } from "../engines/string.js";
import type { MentionPage } from "../fixes/mentions.js";
import { findMentions } from "../scoring/match.js";
import type { AnswerRecord, Business } from "../shared/types.js";

const SHARE = 0.05;
const read = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;

/** Rivals real AI names in at least `share` of the scored answers, most named first. */
export function regularRivals(records: AnswerRecord[], target: string, share = SHARE): Array<{ id: string; answers: number }> {
  const ok = records.filter((r) => r.status === "ok");
  const counts = new Map<string, number>();
  for (const r of ok) for (const id of new Set(r.businesses_mentioned_in_order)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .filter(([id, n]) => id !== target && n >= share * ok.length)
    .sort((a, b) => b[1] - a[1])
    .map(([id, answers]) => ({ id, answers }));
}

export interface PageCoverage {
  url: string;
  channel: MentionPage["channel"];
  questions: number;
  top3: number;
  read: boolean;
  names_target: boolean;
  rivals: string[];
}

/** The words a reader sees: Markdown link targets and bare URLs dropped ("quad%20education" in an image URL is no mention). */
export const visibleText = (markdown: string) => markdown.replace(/\]\([^)]*\)/g, "]").replace(/https?:\/\/\S+/g, " ");

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’ʼ`]/g, "'").replace(/&/g, " and ").replace(/\s+/g, " ");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether the page writes the business's name as a name: some occurrence starts with a
 * capital or a digit. Prose isn't a list of names, so "catch your attention" isn't Catch
 * and "the living room of our dreams" isn't The Living Room. A business with its own
 * ambiguity rule (Quad) is already matched strictly and passes.
 */
export function writtenAsName(text: string, b: Business): boolean {
  if (b.ambiguous) return true;
  const hay = plain(text);
  return [b.name, ...b.aliases].some((n) => {
    const needle = plain(n).trim();
    if (!needle) return false;
    const re = new RegExp(`(^|[^A-Za-z0-9])(${esc(needle)})(?=$|[^A-Za-z0-9])`, "gi");
    return [...hay.matchAll(re)].some((m) => /^[A-Z0-9]/.test(m[2]!));
  });
}

/** One page's coverage from its text. An unread page (blocked, error, empty) names no one. */
export function coverage(page: MentionPage, text: string | undefined, roster: Business[], target: string, regulars: Set<string>): PageCoverage {
  const seen = text ? visibleText(text) : "";
  const byId = new Map(roster.map((b) => [b.id, b]));
  const named = seen ? findMentions(seen, roster).filter((id) => writtenAsName(seen, byId.get(id)!)) : [];
  return {
    url: page.url, channel: page.channel, questions: page.questions.length, top3: page.top3,
    read: !!text, names_target: named.includes(target), rivals: named.filter((id) => regulars.has(id)),
  };
}

/** Pages that name regular rivals but not the target: most questions first, then most rivals. */
export const gaps = (pages: PageCoverage[]) =>
  pages.filter((p) => p.read && !p.names_target && p.rivals.length)
    .sort((a, b) => b.questions - a.questions || b.rivals.length - a.rivals.length || b.top3 - a.top3);

async function readPage(url: string): Promise<string | undefined> {
  try {
    const page = await cached("raw/mention-page", { url, readable: true }, () => fetchMarkdown(url, { readable: true }));
    return page.status < 400 && page.markdown.trim().length > 200 ? page.markdown : undefined;
  } catch {
    return undefined;
  }
}

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error("Usage: rival-coverage.ts <export-dir>");
  const [list, roster, records] = await Promise.all([
    read<{ pages: MentionPage[] }>(path.join(dir, "2b", "mentions.json")),
    read<Business[]>(path.join(dir, "businesses.json")),
    read<AnswerRecord[]>(path.join(dir, "real.json")),
  ]);
  const target = roster[0]!.id;
  const regulars = regularRivals(records, target);
  const ids = new Set(regulars.map((r) => r.id));
  const name = (id: string) => roster.find((b) => b.id === id)?.name ?? id;
  const queue = [...list.pages];
  const out: PageCoverage[] = [];
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) out.push(coverage(p, await readPage(p.url), roster, target, ids));
  };
  await Promise.all(Array.from({ length: 3 }, worker));
  const order = new Map(list.pages.map((p, i) => [p.url, i]));
  out.sort((a, b) => order.get(a.url)! - order.get(b.url)!);
  const found = gaps(out);
  const byRival = regulars.map((r) => ({ ...r, name: name(r.id), pages: out.filter((p) => p.rivals.includes(r.id)).length }));
  const summary = {
    target, pages: out.length, read: out.filter((p) => p.read).length, name_target: out.filter((p) => p.names_target).length,
    name_a_rival: out.filter((p) => p.rivals.length).length, gaps: found.length, regular_rivals: byRival,
  };
  await writeFile(path.join(dir, "2b", "rival-coverage.json"), JSON.stringify({ ...summary, share: SHARE, gap_pages: found, all_pages: out }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 1));
  for (const g of found.slice(0, 20)) console.log(`${String(g.questions).padStart(2)} q  ${g.channel.padEnd(7)} ${g.url}\n      names: ${g.rivals.map(name).join(", ")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

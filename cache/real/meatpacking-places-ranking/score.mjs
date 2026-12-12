import { readFile } from "node:fs/promises";
import { findMentions } from "../../../src/scoring/match.ts";

const load = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
const [captures, audit, roster, panel] = await Promise.all([
  load("candidates.json"), load("../../exports/pastis/raw.json"),
  load("../../exports/pastis/businesses.json"), load("../pastis-replication/panel-ids.json"),
]);
const tracked = roster.filter(({ id }) => panel.includes(id));
const visible = (text) => text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "");
const methods = ["places_top5", "also_in_web_top5", "available_top10"];
const blank = () => ({ covered: 0, extra: 0, missed: 0, absent: 0 });
const totals = Object.fromEntries(methods.map((m) => [m, blank()]));
const pastis = Object.fromEntries(methods.map((m) => [m, blank()]));
const questions = [];
let matched = 0;
let changedLineups = 0;
for (const row of captures) {
  const real = audit.filter((r) => r.prompt_id === row.id && r.engine === "google_ai_mode" && r.status === "ok");
  if (row.web.status !== "ok" || row.places.status !== "ok" || real.length !== 3 || new Set(real.map((r) => r.run)).size !== 3) {
    questions.push({ id: row.id, usable: false, references: real.length });
    continue;
  }
  const reference = [...new Set(real.flatMap((r) => findMentions(visible(r.answer_text), tracked)))];
  const ranked = [...row.candidates].sort((a, b) => Number(b.also_in_web) - Number(a.also_in_web));
  const arms = [row.candidates.slice(0, 5), ranked.slice(0, 5), row.candidates];
  const initial = new Set(arms[0].map((candidate) => candidate.name));
  const membershipChanged = arms[1].some((candidate) => !initial.has(candidate.name));
  if (membershipChanged) changedLineups++;
  const record = { id: row.id, usable: true, membershipChanged, reference };
  for (const [index, method] of methods.entries()) {
    const picked = [...new Set(arms[index].flatMap(({ name }) => findMentions(name, tracked)))];
    record[method] = picked;
    for (const venue of panel) {
      const actual = reference.includes(venue);
      const predicted = picked.includes(venue);
      const outcome = actual ? (predicted ? "covered" : "missed") : (predicted ? "extra" : "absent");
      totals[method][outcome]++;
      if (venue === "pastis") pastis[method][outcome]++;
    }
  }
  questions.push(record);
  matched++;
}
console.log(JSON.stringify({ prompts: captures.length, matched, changedLineups, panel: panel.length, totals, pastis, questions }, null, 2));

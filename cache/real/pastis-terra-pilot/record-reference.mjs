import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const relative = (path) => new URL(path, import.meta.url);
const load = async (path) => JSON.parse(await readFile(relative(path), "utf8"));
const raw = "../../raw/pastis-terra-pilot/";
const prompts = await load("./prompts.json");
const capture = await load("./capture.json");
const mode = process.argv[2];

if (!["--live", "--replay"].includes(mode)) {
  console.log(`Prepared ${prompts.length} questions × 2 runs. Use --live to collect or --replay to read saved answers.`);
  process.exit(0);
}
if (mode === "--live" && !process.env.OPENAI_API_KEY?.trim()) {
  throw new Error("Live Terra audit requires the project's OPENAI_API_KEY in the environment.");
}

process.env.CACHE_ONLY = mode === "--replay" ? "1" : "0";
process.env.CACHE_DIR = fileURLToPath(relative(raw + "requests/"));
process.env.STRING_CHATGPT = "0";
process.env.OPENAI_MODEL = "gpt-6.1-terra";
const { collectAnswers, toRecord } = await import("../../../src/pipeline/audit.ts");
const { Roster } = await import("../../../src/pipeline/roster.ts");
const [target, ...competitors] = await load("../../exports/pastis/businesses.json");
const roster = new Roster(target, competitors);
const answers = await collectAnswers({
  prompts,
  engines: ["chatgpt"],
  runs: 2,
  concurrency: 2,
  area: { location: "New York, New York, US", coordinates: capture.where.coordinates },
});

const rows = answers.map((answer) => {
  const row = toRecord(answer, roster);
  if (row.status === "ok" && !row.cited_urls.some((url) => /^https?:\/\//i.test(url))) {
    return { ...row, status: "error", error: "No public URL citation in the live answer" };
  }
  return row;
});
const usable = rows.filter((row) => row.status === "ok").length;
const name = usable === rows.length ? "api-reference.json" : "api-reference.partial.json";
await mkdir(relative(raw), { recursive: true });
const temp = relative(raw + name + "." + process.pid + ".tmp");
await writeFile(temp, JSON.stringify(rows, null, 2) + "\n");
await rename(temp, relative(raw + name));
console.log(`${usable}/${rows.length} cited answers. Saved ${raw}${name}`);
if (usable < rows.length) process.exitCode = 1;

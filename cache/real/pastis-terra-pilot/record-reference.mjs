import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalOrganicUrl } from "../../../src/simulator/organic.ts";

export const TERRA_MODEL = "gpt-6.1-terra";

const relative = path => new URL(path, import.meta.url);
const load = async path => JSON.parse(await readFile(relative(path), "utf8"));
const raw = fileURLToPath(relative("../../raw/pastis-terra-pilot/"));

export async function writePrivate(directory, name, value) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const destination = join(directory, name);
  const temp = destination + "." + process.pid + ".tmp";
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  await rename(temp, destination);
}

export async function recordReference({ prompts, coordinates, businesses, directory = raw, live }) {
  if (live && (process.env.CACHE_ONLY === "1" || !process.env.OPENAI_API_KEY?.trim())) {
    throw new Error("Live Terra audit requires the project's OPENAI_API_KEY and CACHE_ONLY disabled.");
  }
  process.env.CACHE_ONLY = live ? "0" : "1";
  process.env.CACHE_DIR = join(directory, "requests");
  process.env.STRING_CHATGPT = "0";
  process.env.OPENAI_MODEL = TERRA_MODEL;
  // The shared request cache reads CACHE_DIR when first imported.
  const { collectAnswers, toRecord } = await import("../../../src/pipeline/audit.ts");
  const { Roster } = await import("../../../src/pipeline/roster.ts");
  const [target, ...competitors] = businesses;
  const roster = new Roster(target, competitors);
  const answers = await collectAnswers({
    prompts, engines: ["chatgpt"], runs: 2, concurrency: 2, chatGptAttempts: 1,
    area: { location: "New York, New York, US", coordinates },
  });
  const rows = answers.map(answer => {
    const row = toRecord(answer, roster);
    if (answer.ok && (answer.engine !== "chatgpt" || answer.query !== prompts.find(p => p.id === row.prompt)?.text)) {
      return { ...row, status: "error", error: "Cached answer inputs do not match the pilot" };
    }
    if (row.error === "OpenAI ChatGPT audit returned no answer text") return { ...row, status: "no_answer" };
    if (row.status === "ok" && !row.cited_urls.some(canonicalOrganicUrl)) {
      return { ...row, status: "error", error: "No public URL citation in the live answer" };
    }
    return row;
  });
  const usable = rows.filter(row => row.status === "ok").length;
  const name = usable === rows.length ? "api-reference.json" : "api-reference.partial.json";
  await writePrivate(directory, name, rows);
  return { rows, usable, name };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  if (!["--live", "--replay"].includes(mode)) {
    console.log("Prepared four questions × two runs. Use --live to collect or --replay to read saved answers.");
  } else {
    const [prompts, capture, businesses] = await Promise.all([
      load("./prompts.json"), load("./capture.json"), load("../../exports/pastis/businesses.json"),
    ]);
    const { usable, name } = await recordReference({
      prompts, coordinates: capture.where.coordinates, businesses, live: mode === "--live",
    });
    console.log(`${usable}/${prompts.length * 2} cited answers. Saved ${join(raw, name)}`);
    if (usable < prompts.length * 2) process.exitCode = 1;
  }
}

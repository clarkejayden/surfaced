import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { openStringConnection } from "../../../src/simulator/string-connection.js";

const [phase, limitText, ...capture] = process.argv.slice(2);
const limit = Number(limitText);
assert((phase === "initial" || phase === "follow") && Number.isSafeInteger(limit) && limit >= 0 && limit <= 40);
const plan = spawnSync("python3", ["cache/real/pastis-evidence-gated/retrieve.py", phase, ...capture], { encoding: "utf8" });
assert.equal(plan.status, 0, "Could not plan official-page fetches");
const urls = (JSON.parse(plan.stdout) as string[]).slice(0, limit);
const directory = "cache/raw/pastis-evidence-gated/pages";
await mkdir(directory, { recursive: true, mode: 0o700 });
const { clients, close } = openStringConnection();
try {
  for (const url of urls) {
    let result: { status: string; body?: string };
    try {
      const fetched = await clients.fetchMarkdown(url);
      result = fetched.status !== 200 ? { status: "http_" + fetched.status }
        : fetched.markdown.trim() ? { status: "ok", body: fetched.markdown } : { status: "empty" };
    } catch {
      result = { status: "tool_error" };
    }
    const file = join(directory, createHash("sha256").update(url).digest("hex") + ".json");
    const tmp = file + "." + randomUUID();
    await writeFile(tmp, JSON.stringify({ url, fetched_at: new Date().toISOString(), ...result }), { mode: 0o600 });
    await rename(tmp, file);
    console.log(new URL(url).hostname, result.status);
  }
} finally {
  close();
}

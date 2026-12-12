/**
 * Publish a saved dashboard as a static report the site can open at ?report=<id>:
 *   npm run publish-report -- pastis
 * Copies cache/dashboards/<id>.json to web/public/reports/<id>.json.
 */
import { copyFile, mkdir } from "node:fs/promises";

const id = process.argv[2];
if (!id || !/^[a-z0-9_-]+$/.test(id)) {
  console.error("Usage: npm run publish-report -- <id>   (e.g. pastis)");
  process.exit(1);
}
await mkdir("web/public/reports", { recursive: true });
await copyFile(`cache/dashboards/${id}.json`, `web/public/reports/${id}.json`);
console.log(`Published: open /?report=${id}`);

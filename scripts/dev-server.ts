/**
 * Local stand-in for Netlify Server: serves web/dist and passes /api/* to the
 * same handler. No WebSocket locally; the dashboard falls back to polling.
 *   npm run build:web && npm run dev:server   (then open http://localhost:8888)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import handler from "../netlify/server/index.js";

const DIST = fileURLToPath(new URL("../web/dist/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const port = Number(process.env.PORT ?? 8888);

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  if (req.headers.upgrade) {
    res.writeHead(426).end(); // no WebSockets locally; the dashboard falls back to polling
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/demo/") || url.pathname.startsWith("/s/")) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const r = await handler(
      new Request(url, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  const rel = normalize(url.pathname === "/" ? "index.html" : url.pathname.slice(1)).replace(/^(\.\.[/\\])+/, "");
  try {
    const body = await readFile(join(DIST, rel));
    res.writeHead(200, { "content-type": TYPES[extname(rel)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    const body = await readFile(join(DIST, "index.html"));
    res.writeHead(200, { "content-type": TYPES[".html"] });
    res.end(body);
  }
}).listen(port, () => console.log(`Surfaced dev server on http://localhost:${port}`));

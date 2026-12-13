import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { signedInListingBrowser } from "./browser.js";
import type { StringClients } from "./prepare.js";

type Payload = Record<string, unknown>;

function asObject(value: unknown): Payload {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Payload;
  throw new Error("Unexpected String MCP response");
}

/** Lazily use the local Codex String sign-in without copying its credentials. */
export function openStringConnection(): { clients: StringClients; close(): void } {
  const pending = new Map<number, { resolve(value: unknown): void; reject(reason: Error): void }>();
  let child: ReturnType<typeof launch> | undefined;
  let thread: Promise<string> | undefined;
  let sequence = 0;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    for (const waiter of pending.values()) waiter.reject(new Error("String MCP connection closed"));
    pending.clear();
    child?.stdin.end();
    child?.kill();
  }

  function launch() {
    const process = spawn("codex", ["app-server", "--listen", "stdio://"], { stdio: ["pipe", "pipe", "ignore"] });
    process.once("error", close);
    process.once("exit", close);
    process.stdin.on("error", close);
    createInterface({ input: process.stdout }).on("line", (line) => {
      let message: Payload;
      try {
        message = asObject(JSON.parse(line));
      } catch {
        return;
      }
      if (typeof message.id !== "number" || !("result" in message || "error" in message)) return;
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error("String MCP request failed. Check the Codex String sign-in."));
      else waiter.resolve(message.result);
    });
    return process;
  }

  function request(method: string, params: Payload): Promise<unknown> {
    if (closed) return Promise.reject(new Error("String MCP connection closed"));
    const process = child ??= launch();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(close, 90_000);
      pending.set(id, {
        resolve(value) {
          clearTimeout(timer);
          resolve(value);
        },
        reject(reason) {
          clearTimeout(timer);
          reject(reason);
        },
      });
      process.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  async function connect() {
    await request("initialize", {
      clientInfo: { name: "surfaced-freezer", version: "1" },
      capabilities: { experimentalApi: true },
    });
    child!.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
    const started = asObject(await request("thread/start", { ephemeral: true }));
    const id = asObject(started.thread).id;
    if (typeof id !== "string") throw new Error("Missing Codex thread ID for String");
    return id;
  }

  async function call(tool: string, args: Payload) {
    if (process.env.CACHE_ONLY === "1") throw new Error("String MCP remote call disabled in CACHE_ONLY mode");
    const threadId = await (thread ??= connect());
    const result = asObject(await request("mcpServer/tool/call", { threadId, server: "string", tool, arguments: args }));
    if (result.isError) throw new Error("String rejected the request. Check your String connection.");
    if (result.structuredContent) return asObject(result.structuredContent);
    for (const part of Array.isArray(result.content) ? result.content : []) {
      if (part?.type !== "text") continue;
      try {
        return asObject(JSON.parse(part.text));
      } catch {
        // Some servers include a human-readable status before the JSON payload.
      }
    }
    throw new Error("Missing String tool data");
  }

  const clients: StringClients = {
    async searchGoogle(query, where) {
      const result = await call("web_access_search", { query, ...where });
      if (!Array.isArray(result.results)) {
        if (result.results == null && (result.zeroResults === true || (Array.isArray(result.places) && result.places.length))) {
          return { ...result, results: [] };
        }
        throw new Error("Missing String results");
      }
      return result;
    },
    async fetchMarkdown(url, options) {
      const result = await call("web_access_fetch", { url, format: "markdown", ...options });
      if (typeof result.statusCode !== "number" || typeof result.body !== "string") {
        throw new Error("Missing String page or status");
      }
      return { url, status: result.statusCode, markdown: result.body };
    },
    browserCacheKey: "browser-signed-in-v1",
    browser: signedInListingBrowser((url) => call("web_access_interact", {
      url, format: "markdown",
      actions: [{ type: "wait", selector: "h1", state: "visible", timeout: 14_000 }],
    })),
  };
  return { clients, close };
}

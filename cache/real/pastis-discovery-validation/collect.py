"""Write authenticated String app-server responses to a private replay cache."""
import asyncio
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import time

PACKET = Path(__file__).resolve().parent
RAW = Path("cache/raw/pastis-discovery-validation")
WHERE = {
    "location": "Meatpacking District, New York, NY",
    "coordinates": {"latitude": 40.7406, "longitude": -74.008, "radius": 1000},
    "language": "en",
}


def stamp():
    return datetime.now(timezone.utc).isoformat()


def load(path):
    return json.loads(path.read_bytes())


def write(path, data):
    with path.open("x") as out:
        json.dump(data, out, ensure_ascii=False, indent=2)
        out.write("\n")


class Bridge:
    def __init__(self):
        self.pending = {}
        self.sequence = 0

    async def start(self):
        env = os.environ.copy()
        for key in ("OPENAI_API_KEY", "CODEX_API_KEY", "ANTHROPIC_API_KEY"):
            env.pop(key, None)
        self.proc = await asyncio.create_subprocess_exec(
            "codex", "app-server", "--listen", "stdio://", stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE, stderr=subprocess.DEVNULL, env=env,
            limit=20_000_000,
        )
        self.reader = asyncio.create_task(self.receive())
        await self.rpc("initialize", {"clientInfo": {"name": "surfaced-validation", "version": "1"}})
        await self.send({"method": "initialized"})
        reply = await self.rpc("thread/start", {"cwd": str(Path.cwd()), "ephemeral": True})
        self.thread = reply["result"]["thread"]["id"]

    async def receive(self):
        try:
            while line := await self.proc.stdout.readline():
                message = json.loads(line)
                future = self.pending.get(message.get("id"))
                if future and not future.done():
                    future.set_result(message)
        finally:
            for future in self.pending.values():
                if not future.done():
                    future.set_exception(ConnectionError("String app-server stream closed"))

    async def send(self, message):
        self.proc.stdin.write((json.dumps(message, ensure_ascii=False) + "\n").encode())
        await self.proc.stdin.drain()

    async def rpc(self, method, params):
        self.sequence += 1
        request = {"method": method, "id": self.sequence, "params": params}
        future = asyncio.get_running_loop().create_future()
        self.pending[self.sequence] = future
        try:
            await self.send(request)
            return await asyncio.wait_for(future, 120)
        finally:
            self.pending.pop(request["id"], None)

    async def call(self, tool, args):
        return await self.rpc("mcpServer/tool/call", {
            "threadId": self.thread, "server": "string", "tool": tool, "arguments": args,
        })

    async def close(self):
        if self.proc.returncode is None:
            self.proc.terminate()
        await self.proc.wait()
        await self.reader


def result_data(envelope):
    result = envelope.get("result", {})
    if result.get("isError") or "error" in envelope:
        return None
    return result.get("structuredContent")


def error_kind(envelope):
    if not envelope:
        return "transient"
    description = json.dumps(envelope.get("error") or envelope.get("result", {}).get("content", [])).lower()
    if any(x in description for x in ("401", "402", "unauthoriz", "not logged in", "credit balance", "payment required", "no such mcp server", "unknown mcp server", "not found")):
        return "blocked"
    if any(x in description for x in ("408", "429", "500", "502", "503", "504", "529", "timeout", "timed out", "transport", "connection", "temporarily")):
        return "transient"
    return "tool_error"


def verify_freeze():
    registered = ["protocol.md", "prompts.json", "intent-queries.json"]
    for name in registered:
        current = (PACKET / name).read_bytes()
        assert registered_bytes(name) == current, f"Preregistered {name} has changed"


def registered_bytes(name):
    relative = (PACKET / name).relative_to(Path.cwd())
    return subprocess.check_output(["git", "show", f"968be5b:{relative}"])


async def main(stage):
    verify_freeze()
    prompts = load(PACKET / "prompts.json")
    intents = load(PACKET / "intent-queries.json")
    if stage == "reference":
        for seal_name in ("predictions-seal.json", "forecast-seal.json"):
            sealed = load(RAW / seal_name)
            for name, digest in sealed["artifacts"].items():
                assert sha256((RAW / name).read_bytes()).hexdigest() == digest
    specs = {
        "ordinary": [(p["id"], {**WHERE, "query": p["text"]}) for p in prompts]
            + [(f"{intent}.{i}", {**WHERE, "query": query})
               for intent, queries in intents.items() for i, query in enumerate(queries, 1)],
        "reference": [(f"{p['id']}-{i}", {**WHERE, "query": p["text"], "aiMode": True})
                      for i in range(3) for p in prompts],
        "probe": [],
    }
    jobs = ([(x["key"], x["args"]) for x in load(RAW / "ranked-evidence.json")["pages"]]
            if stage == "pages" else specs[stage])
    assert len(jobs) <= {"ordinary": 40, "pages": 90, "reference": 90, "probe": 0}[stage]
    work = RAW / stage
    work.mkdir(exist_ok=True, parents=True, mode=0o700)
    budget = RAW / "string-budget"
    budget.mkdir(exist_ok=True, mode=0o700)
    retry_count = len(list(RAW.glob("*/*.attempt-2.json")))
    bridge = Bridge()
    await bridge.start()
    stopped = None

    async def balance():
        previous = list(budget.glob("20*.json"))
        if previous:
            # The authenticated balance endpoint permits one read per minute per IP.
            await asyncio.sleep(max(0., 61 - (time.time() - max(p.stat().st_mtime for p in previous))))
        reply = await bridge.call("web_access_balance", {})
        data = result_data(reply)
        # Keep full response envelopes private.
        write(budget / (stamp().replace(":", "") + ".json"), reply)
        if not isinstance(data, dict) or not isinstance(data.get("spent"), (float, int)):
            return None
        return data

    async def work_slot(identity, args):
        nonlocal retry_count, stopped
        path = work / (identity + ".json")
        if path.exists() or stopped:
            return
        tool = "web_access_fetch" if stage == "pages" else "web_access_search"
        for attempt in (1, 2):
            attempt_path = work / f"{identity}.attempt-{attempt}.json"
            if attempt_path.exists():
                record = load(attempt_path)
                assert record["args"] == args
            else:
                started = stamp()
                try:
                    envelope = await bridge.call(tool, args)
                except (TimeoutError, ConnectionError):
                    envelope = None
                record = {"started_at": started, "captured_at": stamp(), "args": args, "thread_sha256": sha256(bridge.thread.encode()).hexdigest(), "envelope": envelope}
                write(attempt_path, record)
            envelope = record["envelope"]
            data = result_data(envelope) if envelope else None
            status = "ok" if data is not None else error_kind(envelope)
            if status == "blocked":
                stopped = "transport_blocked"
            if status != "transient" or attempt == 2 or retry_count >= 10 or stopped:
                if stage == "reference" and data is not None:
                    data = data.get("aiMode")
                write(path, {
                    "id": identity, "args": args, "status": "ok" if status == "ok" else "error",
                    "reason": status, "captured_at": record["captured_at"], "attempt": attempt,
                    "receipt_sha256": sha256(attempt_path.read_bytes()).hexdigest(), "data": data,
                })
                return
            retry_count += 1
            await asyncio.sleep(2)

    try:
        opening = await balance()
        first = budget / "opening.json"
        if not opening:
            print("String balance could not be verified")
            return
        if not first.exists():
            write(first, {k: opening[k] for k in ("spent", "remaining", "asOf")})
        opening_spend = load(first)["spent"]
        current = opening
        for offset in range(0, len(jobs), 10):
            if current["spent"] - opening_spend >= 1.50 or current["remaining"] < .50 or stopped:
                stopped = stopped or "budget_guard"
                break
            batch = jobs[offset:offset + 10]
            if all((work / (key + ".json")).exists() for key, _ in batch):
                continue
            await asyncio.gather(*(work_slot(*job) for job in batch))
            current = await balance()
            if not current:
                stopped = "balance_unavailable"
                break
            print(stage, min(offset + 10, len(jobs)), "/", len(jobs), flush=True)
        summary = {"stage": stage, "planned": len(jobs), "stopped": stopped,
                   "account_spend_delta": round(current["spent"] - opening_spend, 6) if current else None,
                   "completed": sum((work / (key + ".json")).exists() for key, _ in jobs)}
        write(work / f"collection-{stamp().replace(':', '')}.json", summary)
        print(json.dumps(summary))
    finally:
        await bridge.close()


if __name__ == "__main__":
    os.umask(0o077)
    asyncio.run(main(sys.argv[1]))

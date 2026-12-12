"""One live collection using the prior signed-in String MCP bridge. No replay calls."""
import asyncio
import importlib.util
import os
from pathlib import Path
import subprocess
import time

from packet import HERE, ROOT, WHERE, digest, load

spec = importlib.util.spec_from_file_location("discovery_transport", HERE.parent / "pastis-discovery-validation/collect.py")
transport = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transport)
RAW = ROOT / "cache/raw/pastis-repeat-forecast"
CAP = .75
# Same plan's earlier AI Mode receipts showed $0.0012 per request.
# Reserve $0.008 for every scheduled or potential retry request.
RESERVE = .008
RETRIES = 6


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


async def collect():
    revision = git("rev-parse", "HEAD").decode().strip()
    for file in HERE.iterdir():
        if file.is_file():
            assert git("show", revision + ":" + str(file.relative_to(ROOT))) == file.read_bytes()
    locked = load(HERE / "locked.json")
    assert len(locked["questions"]) == 26 and locked["settings"] == WHERE
    assert digest((HERE / "history.json").read_bytes()) == locked["history_sha256"]
    # Create once. Leave all attempt records in place even if interrupted.
    RAW.mkdir(parents=True, mode=0o700)
    transport.write(RAW / "seal.json", {"commit": revision, "sealed_at": transport.stamp(),
                                         "locked_sha256": digest((HERE / "locked.json").read_bytes())})
    jobs = [(f"{key}-{run}", {**WHERE, "query": row["text"], "aiMode": True})
            for run in range(3) for key, row in locked["questions"].items()]
    bridge = transport.Bridge()
    retries = 0
    attempts = 0
    stopped = None
    last_balance = 0
    balance_index = 0
    pool = asyncio.Semaphore(8)

    async def balance():
        nonlocal last_balance, balance_index
        await asyncio.sleep(max(0, 61 - (time.monotonic() - last_balance)))
        last_balance = time.monotonic()
        reply = await bridge.call("web_access_balance", {})
        transport.write(RAW / f"balance-{balance_index}.json", reply)
        balance_index += 1
        data = transport.result_data(reply)
        if isinstance(data, dict) and all(isinstance(data.get(k), (float, int)) for k in ("spent", "remaining", "held")):
            return data
        return None

    async def request(key, args):
        nonlocal retries, attempts, stopped
        for attempt in (1, 2):
            async with pool:
                if stopped:
                    return
                if attempt == 2:
                    if retries >= RETRIES:
                        return
                    retries += 1
                attempts += 1
                started = transport.stamp()
                try:
                    envelope = await bridge.call("web_access_search", args)
                except (TimeoutError, ConnectionError):
                    envelope = None
                captured = transport.stamp()
                status = "ok" if envelope and transport.result_data(envelope) is not None else transport.error_kind(envelope)
                transport.write(RAW / f"{key}.attempt-{attempt}.json", {
                    "args": args, "started_at": started, "captured_at": captured,
                    "thread_sha256": digest(bridge.thread.encode()), "status": status, "envelope": envelope,
                })
                if status == "blocked":
                    stopped = "transport_or_credit_blocked"
            if status != "transient":
                return
            if attempt == 1:
                await asyncio.sleep(2)

    try:
        await bridge.start()
        opening = current = await balance()
        if not opening:
            stopped = "opening_balance_unavailable"
        for begin, end in ((0, 13), (13, 39), (39, 65), (65, 78)):
            if stopped:
                break
            reserve = RESERVE * (78 - begin + RETRIES - retries)
            if (current["spent"] - opening["spent"] + current["held"] + reserve > CAP
                    or current["remaining"] < reserve or current.get("exhausted")):
                stopped = "budget_guard"
                break
            await asyncio.gather(*(request(*job) for job in jobs[begin:end]))
            current = await balance()
            if not current:
                stopped = stopped or "balance_unavailable"
            print(f"Reference slots scheduled through {end}/78, attempts {attempts}", flush=True)
        summary = {"planned": len(jobs), "attempts": attempts, "retries": retries, "stop": stopped,
                   "balance_reads": balance_index,
                   "account_spend_delta_usd": round(current["spent"] - opening["spent"], 6) if current and opening else None}
        transport.write(RAW / "summary.json", summary)
        print(summary, flush=True)
    finally:
        if hasattr(bridge, "proc"):
            await bridge.close()


if __name__ == "__main__":
    os.umask(0o077)
    asyncio.run(collect())

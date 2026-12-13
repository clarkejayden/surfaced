"""Run a command with the same macOS credential hook as surfaced-sim."""
import getpass
import os
from pathlib import Path
import subprocess
import sys

env = os.environ.copy()
if not env.get("ANTHROPIC_API_KEY"):
    key = subprocess.run(
        ["/usr/bin/security", "find-generic-password", "-a", getpass.getuser(),
         "-s", "Surfaced Anthropic API", "-w"],
        capture_output=True, text=True, check=False,
    )
    if key.returncode != 0 or not key.stdout.strip():
        sys.exit("Surfaced Anthropic Keychain credential unavailable")
    env["ANTHROPIC_API_KEY"] = key.stdout.strip()
workspace = Path.home() / ".config/surfaced/anthropic-workspace"
if workspace.is_file():
    env.setdefault("ANTHROPIC_WORKSPACE_ID", workspace.read_text().strip())
os.execvpe(sys.argv[1], sys.argv[1:], env)

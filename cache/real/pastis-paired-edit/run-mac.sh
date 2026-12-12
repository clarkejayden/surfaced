#!/bin/sh
set +x
set -eu
packet=$(dirname "$0")
mode=${1:---record}
if [ "$mode" = "--record" ] && [ -f "$packet/run.json" ]; then
  echo "This packet already has a run record. Preserve it and replay it offline." >&2
  exit 1
fi
unset ANTHROPIC_API_KEY ANTHROPIC_WORKSPACE_ID OPENAI_API_KEY GEMINI_API_KEY STRING_API_KEY
key=$(/usr/bin/security find-generic-password -a "$(/usr/bin/id -un)" -s "Surfaced Anthropic API" -w 2>/dev/null) || {
  echo "Surfaced app credential unavailable in the local macOS keychain." >&2
  exit 1
}
if [ -z "$key" ]; then
  echo "Surfaced app credential is empty." >&2
  exit 1
fi
workspace=
workspace_file="$HOME/.config/surfaced/anthropic-workspace"
if [ -r "$workspace_file" ]; then
  workspace=$(/bin/cat "$workspace_file")
fi
ANTHROPIC_API_KEY="$key"
ANTHROPIC_WORKSPACE_ID="$workspace"
export ANTHROPIC_API_KEY ANTHROPIC_WORKSPACE_ID
unset key workspace
exec node --import tsx "$packet/replay.mjs" "$mode"

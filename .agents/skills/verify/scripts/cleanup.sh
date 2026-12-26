#!/usr/bin/env bash
set -euo pipefail

if [ -z "${VERIFY_ROOT:-}" ] || [ ! -f "$VERIFY_ROOT/state.env" ]; then
  echo "cleanup.sh: VERIFY_ROOT state.env not found; nothing to stop." >&2
  exit 0
fi

# shellcheck disable=SC1091
source "$VERIFY_ROOT/state.env"

if [ -n "${SERVER_PID:-}" ] && kill -0 "$SERVER_PID" >/dev/null 2>&1; then
  pkill -TERM -P "$SERVER_PID" >/dev/null 2>&1 || true
  kill -TERM "$SERVER_PID" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do
    if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
      break
    fi
    sleep 0.2
  done
  if kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    pkill -KILL -P "$SERVER_PID" >/dev/null 2>&1 || true
    kill -KILL "$SERVER_PID" >/dev/null 2>&1 || true
  fi
fi

echo "cleanup ok: stopped pid=${SERVER_PID:-none}; preserved evidence at $EVIDENCE_DIR"

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../../../.." && pwd)"
VERIFY_HOST="${VERIFY_HOST:-127.0.0.1}"
VERIFY_PORT="${VERIFY_PORT:-8088}"
VERIFY_PG_PORT="${VERIFY_PG_PORT:-5462}"
PG_CONTAINER="${PG_CONTAINER:-village-door-access-pg-verify}"
RUN_ID="$(date +%Y%m%d-%H%M%S)-$$"
VERIFY_ROOT="${VERIFY_ROOT:-/tmp/village-door-access-verify-$RUN_ID}"
EVIDENCE_DIR="$VERIFY_ROOT/evidence"
STATE_FILE="$VERIFY_ROOT/state.env"
SERVER_LOG="$VERIFY_ROOT/vite.log"
BASE_URL="http://$VERIFY_HOST:$VERIFY_PORT"
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$VERIFY_PG_PORT/village"

if lsof -iTCP:"$VERIFY_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "launch.sh: port $VERIFY_PORT is already in use; set VERIFY_PORT to a free port." >&2
  exit 1
fi

mkdir -p "$EVIDENCE_DIR"

if ! docker info >/dev/null 2>&1; then
  echo "launch.sh: Docker daemon is not reachable." >&2
  exit 1
fi

if ! docker ps -a --format '{{.Names}}' | grep -qx "$PG_CONTAINER"; then
  docker run -d \
    --name "$PG_CONTAINER" \
    -e POSTGRES_USER=postgres \
    -e POSTGRES_PASSWORD=postgres \
    -e POSTGRES_DB=village \
    -p "127.0.0.1:$VERIFY_PG_PORT:5432" \
    postgres:16 >/dev/null
else
  docker start "$PG_CONTAINER" >/dev/null
fi

PG_READY=0
for _ in $(seq 1 40); do
  if docker exec "$PG_CONTAINER" pg_isready -U postgres -d village >/dev/null 2>&1; then
    PG_READY=1
    break
  fi
  sleep 0.5
done
if [ "$PG_READY" -ne 1 ]; then
  echo "launch.sh: Postgres container $PG_CONTAINER did not become ready." >&2
  exit 1
fi

(
  cd "$ROOT_DIR"
  DATABASE_URL="$DATABASE_URL" DATABASE_URL_UNPOOLED="$DATABASE_URL" pnpm db:migrate >"$VERIFY_ROOT/migrate.log" 2>&1
)

cd "$ROOT_DIR"
DATABASE_URL="$DATABASE_URL" \
DATABASE_URL_UNPOOLED="$DATABASE_URL" \
  pnpm exec vite dev --host "$VERIFY_HOST" --port "$VERIFY_PORT" --strictPort >"$SERVER_LOG" 2>&1 &
SERVER_PID=$!

cat >"$STATE_FILE" <<EOF
export VERIFY_ROOT="$VERIFY_ROOT"
export EVIDENCE_DIR="$EVIDENCE_DIR"
export BASE_URL="$BASE_URL"
export VERIFY_HOST="$VERIFY_HOST"
export VERIFY_PORT="$VERIFY_PORT"
export VERIFY_PG_PORT="$VERIFY_PG_PORT"
export PG_CONTAINER="$PG_CONTAINER"
export DATABASE_URL="$DATABASE_URL"
export DATABASE_URL_UNPOOLED="$DATABASE_URL"
export SERVER_PID="$SERVER_PID"
export SERVER_LOG="$SERVER_LOG"
EOF

cleanup_on_error() {
  VERIFY_ROOT="$VERIFY_ROOT" "$ROOT_DIR/.agents/skills/verify/scripts/cleanup.sh" >/dev/null 2>&1 || true
}

READY=0
for _ in $(seq 1 60); do
  if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    echo "launch.sh: Vite exited before becoming ready. Tail of $SERVER_LOG:" >&2
    tail -n 30 "$SERVER_LOG" >&2 || true
    cleanup_on_error
    exit 1
  fi
  BODY="$(curl -sf --max-time 2 "$BASE_URL/" || true)"
  if printf '%s' "$BODY" | grep -q "Registra tu visita" && printf '%s' "$BODY" | grep -q "Código oculto"; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  echo "launch.sh: Timed out waiting for $BASE_URL/ to serve usable SSR HTML." >&2
  tail -n 30 "$SERVER_LOG" >&2 || true
  cleanup_on_error
  exit 1
fi

echo "VERIFY_ROOT=$VERIFY_ROOT"
echo "BASE_URL=$BASE_URL"
echo "EVIDENCE_DIR=$EVIDENCE_DIR"
echo "STATE=$STATE_FILE"

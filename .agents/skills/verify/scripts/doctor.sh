#!/usr/bin/env bash
set -euo pipefail

if [ -z "${VERIFY_ROOT:-}" ] || [ ! -f "$VERIFY_ROOT/state.env" ]; then
  echo "doctor.sh: set VERIFY_ROOT to the directory printed by launch.sh." >&2
  exit 1
fi

# shellcheck disable=SC1091
source "$VERIFY_ROOT/state.env"

kill -0 "$SERVER_PID" >/dev/null 2>&1 || {
  echo "doctor.sh: recorded Vite PID $SERVER_PID is not running." >&2
  exit 1
}

lsof -iTCP:"$VERIFY_PORT" -sTCP:LISTEN >/dev/null 2>&1 || {
  echo "doctor.sh: port $VERIFY_PORT has no listener." >&2
  exit 1
}

docker exec "$PG_CONTAINER" pg_isready -U postgres -d village >/dev/null 2>&1 || {
  echo "doctor.sh: Postgres container $PG_CONTAINER is not ready." >&2
  exit 1
}

HOME_HTML="$(curl -sf --max-time 5 "$BASE_URL/")"
printf '%s' "$HOME_HTML" | grep -q "Registra tu visita" || {
  echo "doctor.sh: homepage missing heading." >&2
  exit 1
}
printf '%s' "$HOME_HTML" | grep -q 'aria-label="Código oculto"' || {
  echo "doctor.sh: homepage Access Code is not masked before Visit submission." >&2
  exit 1
}

for route in /about /contact /privacy /llms.txt /sitemap.xml /robots.txt /.well-known/agent-skills/index.json; do
  STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL$route")"
  if [ "$STATUS" != "200" ]; then
    echo "doctor.sh: expected 200 on $route, got $STATUS." >&2
    exit 1
  fi
done

MD_404_STATUS="$(curl -s -H 'Accept: text/markdown' -o /dev/null -w '%{http_code}' --max-time 5 "$BASE_URL/nonexistent-verify-probe")"
if [ "$MD_404_STATUS" != "404" ]; then
  echo "doctor.sh: expected 404 on Markdown 404 probe, got $MD_404_STATUS." >&2
  exit 1
fi

echo "doctor ok: $BASE_URL (pid=$SERVER_PID, pg=$PG_CONTAINER:$VERIFY_PG_PORT)"

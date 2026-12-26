---
name: verify
description: Drive Village Door Access live across every Visitor, Operator, Location lifecycle, DB migration, and public agent-readiness feature against local Docker PostgreSQL. Use when proving a UI, route, auth, or database change with real browser and Postgres evidence.
---

# Verify Village Door Access

Village Door Access is a TanStack Start web application backed by local Docker PostgreSQL via Prisma. Spanish appears only in UI strings; code and docs are English. The primary surfaces are the Visitor flow (`/`), Operator sign-in and Admin (`/login`, `/admin`), and public trust/agent-readiness routes (`/about`, `/contact`, `/privacy`, `/llms.txt`, `/sitemap.xml`, `/robots.txt`, `/.well-known/agent-skills/index.json`).

Read [features/README.md](./features/README.md) first, then follow each feature file. Drive every entry point listed in the map.

## Launch

Start an isolated verification instance against local Docker PostgreSQL (`village-door-access-pg-verify`, default port `5462`) and an isolated Vite server (default `http://127.0.0.1:8088`). Launch runs `pnpm db:migrate` against the local Docker container, verifies the seed Location `Acceso 1` loads without leaking any Access Code, and refuses to attach to an occupied app port.

```bash
chmod +x .agents/skills/verify/scripts/*.sh
.agents/skills/verify/scripts/launch.sh
export VERIFY_ROOT=<printed VERIFY_ROOT>
```

Override `VERIFY_PORT` (default `8088`) or `VERIFY_PG_PORT` (default `5462`) if a port is occupied. Launch prints `VERIFY_ROOT`, `BASE_URL`, `EVIDENCE_DIR`, and `STATE`. Source `"$VERIFY_ROOT/state.env"` before driving.

Ready means `GET $BASE_URL/` returns HTTP 200 containing `Registra tu visita`, `Acceso 1`, and `aria-label="Código oculto"` (confirming the door Access Code is masked before a Visit is registered).

## Doctor

Read-only health check. Run before the first drive and after any unexpected failure.

```bash
VERIFY_ROOT=<dir> .agents/skills/verify/scripts/doctor.sh
```

Pass confirms: the recorded `SERVER_PID` is alive, `VERIFY_PORT` is listening, Docker container `village-door-access-pg-verify` responds to `pg_isready`, `/` renders with masked code, `/about`, `/contact`, `/privacy`, `/llms.txt`, and `/sitemap.xml` return 200, and an unknown path returns HTTP 404 (and `text/markdown` when `Accept: text/markdown` is sent).

## Drive

Source `state.env`, confirm `doctor.sh` passes, then drive using Playwright (`scripts/access-flow.mjs "$BASE_URL"`) or browser automation with stable ARIA roles and labels:

```bash
# shellcheck disable=SC1091
source "$VERIFY_ROOT/state.env"
VERIFY_ROOT="$VERIFY_ROOT" .agents/skills/verify/scripts/doctor.sh
node scripts/access-flow.mjs "$BASE_URL"
```

Stable UI handles from `src/routes/index.tsx`, `src/routes/login.tsx`, `src/routes/admin.tsx`, and `src/components/`:

| Handle | Kind | Route |
| --- | --- | --- |
| `Registra tu visita` | heading level 1 | `/` |
| `Acceso 1` | tab (or option when >3 mobile / >6 desktop) | `/` and `/admin` |
| `Nombre y apellidos` | textbox | `/` |
| `Registrar visita` | button | `/` |
| `Código oculto` | output (`aria-label`) | `/` before Visit submission |
| `Copiar código` | button (`aria-label`) | `/` after Visit submission |
| `Gestión` | link | header on all routes |
| `Contraseña` | textbox (`type="password"`) | `/login` |
| `Entrar` | button | `/login` |
| `Gestión` | heading level 1 | `/admin` |
| `Rotar código` | button (requires two clicks) | `/admin` |
| `Pegatina QR` | collapsible button | `/admin` |
| `Nombre` | textbox (`#rename-location`) | `/admin` |
| `Guardar` | button | `/admin` |
| `Archivar` / `Restaurar` | button | `/admin` |
| `Añadir ubicación` | button (`aria-label`) | `/admin` |
| `Salir` | button | `/admin` |

Local Operator demo Password is `acceso1a` when `ADMIN_PASSWORD` is unset. Never run destructive mutations against a remote database.

## Evidence

Save proof artifacts under `$VERIFY_ROOT/evidence/<feature>/`. Cleanup never removes `$VERIFY_ROOT/evidence`.

- Capture both the action and the resulting state (screenshots, HTTP status + headers + body, and direct `psql` read-back inside `village-door-access-pg-verify` for DB mutations).
- For Visit registration, prove the row exists in `visits` and `locations.visit_count` incremented.
- For Access Code rotation, prove `access_codes` has exactly one row with `ended_at IS NULL` matching `locations.current_code`.
- For Location archive and restore, prove `locations.archived_at` transitions without hard-deleting rows.

## Cleanup

Stops only the Vite server PID recorded in `$VERIFY_ROOT/state.env`, leaves Docker Postgres `village-door-access-pg-verify` and its volume intact, and preserves `$VERIFY_ROOT/evidence`.

```bash
VERIFY_ROOT=<dir> .agents/skills/verify/scripts/cleanup.sh
ls -la "$VERIFY_ROOT/evidence"
```

Never kill processes by name (`killall node`) and never drop or remove Docker volumes.

## Helpers

All helper scripts live under `.agents/skills/verify/scripts/` and are executable:

- `.agents/skills/verify/scripts/launch.sh` starts Docker Postgres, runs `pnpm db:migrate`, launches Vite on an isolated port, and writes `$VERIFY_ROOT/state.env`.
- `.agents/skills/verify/scripts/doctor.sh` checks process liveness, Postgres readiness, SSR masking, public routes, and Markdown 404 negotiation.
- `.agents/skills/verify/scripts/cleanup.sh` terminates the recorded Vite server process group while keeping `$VERIFY_ROOT/evidence`.

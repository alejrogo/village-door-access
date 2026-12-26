# Location lifecycle and DB migrations

An Operator creates new Locations, renames them, archives unused Locations (while blocked from archiving the last active Location), and restores archived Locations without hard-deleting Locations, Visits, or Access Code history.

## Sub-features

- `db-migrations`: `_prisma_migrations` records `0001_schema` and seed Location `Acceso 1` exists.
- `loc-create`: Creating a Location initializes a four-digit code and one open `access_codes` row.
- `loc-rename`: Renaming updates the Location name in both Admin and Visitor views and rejects duplicate names.
- `loc-archive`: Archiving removes the Location from `/` and blocks new Visits while preserving it in `/admin`.
- `loc-last-active`: Archiving is disabled/refused when only one active Location remains.
- `loc-restore`: Restoring returns the Location to `/` with its Visit history intact.

## How to get to it (user POV)

- Sign in as Operator at `/login` and manage Locations from `/admin`.

## Driving it with Playwright

Preconditions: Signed in at `$BASE_URL/admin`, `$VERIFY_ROOT/state.env` sourced, and `doctor.sh` passing.

- **Migration proof:** Query `_prisma_migrations` via `docker exec "$PG_CONTAINER" psql -U postgres -d village` and assert `0001_schema` is applied with `finished_at IS NOT NULL`.
- **Create Location:** Fill `#new-location` with a unique name (e.g. `Pabellón Norte`), click `Añadir ubicación`, wait for `Ubicación creada.`, assert the new Location is selected with a four-digit code.
- **Rename Location:** Update `#rename-location` to a new unique name, click `Guardar`, wait for `Nombre actualizado.`, and confirm the updated name in `psql`.
- **Archive Location:** Click `Archivar`, wait for `Ubicación archivada.`, confirm `archived_at IS NOT NULL` in `psql`, and open `$BASE_URL/` in a second tab to confirm the archived Location does not appear on the Visitor picker.
- **Restore Location:** Back on `/admin`, click `Restaurar`, wait for `Ubicación restaurada.`, confirm `archived_at IS NULL` in `psql`, and confirm the Location reappears on `$BASE_URL/`.
- **Last-active protection:** When only one active Location exists, confirm the `Archivar` button is disabled (`pnpm test:postgres` also proves server-side refusal).

## Gotchas

- Locations are never hard-deleted through the UI; if a verification run creates a disposable Location and needs a clean DB state afterward, clean only that test Location row in `village-door-access-pg-verify` after saving proof artifacts.

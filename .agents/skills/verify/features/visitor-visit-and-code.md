# Visitor Visit and Access Code

A Visitor opens `/`, picks a Location (or lands from a door QR sticker `/?location=<id>`), submits their name and surnames, and sees that Location's current four-digit Access Code without the code ever leaking beforehand.

## Sub-features

- `visitor-mask`: Access Code is masked (`Código oculto`) before a Visit is submitted.
- `visitor-register`: Valid Spanish name registers a Visit, reveals a four-digit code, and increments lifetime `visit_count`.
- `visitor-dedup`: Repeating the same name at the same Location within 90 seconds returns the code without creating a duplicate row or incrementing `visit_count`.
- `visitor-validation`: Digits, 1-char names, or filled hidden honeypot field are rejected without revealing the code.
- `visitor-stale-qr`: Unknown or archived `/?location=<id>` shows `Esta puerta no está disponible.` and disables submission rather than swapping to another door.

## How to get to it (user POV)

- Open `$BASE_URL/` directly.
- Open `$BASE_URL/?location=00000000-0000-4000-8000-000000000001` (simulating a door QR sticker).
- Open `$BASE_URL/?location=00000000-0000-4000-8000-999999999999` (simulating a stale/archived QR sticker).

## Driving it with Playwright

Preconditions: `$VERIFY_ROOT/state.env` sourced and `doctor.sh` passing.

- **Mask check:** Open `$BASE_URL/`, assert `[aria-label="Código oculto"]` is visible, assert raw HTML contains no `aria-label="Código \d \d \d \d"`, and assert `90 días` RGPD copy is visible.
- **Validation rejection:** Fill `Nombre y apellidos` with `Ana 123`, click `Registrar visita`, assert error toast `Usa solo letras, espacios y apóstrofos.` appears and `[aria-label="Código oculto"]` stays masked.
- **Visit submission + DB proof:** Fill `Nombre y apellidos` with a unique valid name (e.g. `María Verificación`), click `Registrar visita`, wait for `[aria-label^="Código "]:not([aria-label="Código oculto"])`, click `Copiar código`, and confirm the Visit row and incremented `locations.visit_count` via `psql` in `village-door-access-pg-verify`.
- **90-second duplicate idempotence:** Submit the same name at the same Location again immediately; assert code displays and `locations.visit_count` did not increment a second time in `psql`.
- **Stale QR check:** Navigate to `$BASE_URL/?location=00000000-0000-4000-8000-999999999999`, assert `Esta puerta no está disponible.` is visible and `Registrar visita` is disabled.

## Gotchas

- Never use digits inside the Visitor test name: `VISITOR_NAME_PATTERN` rejects digits by design.
- Switching Locations clears the revealed code so a Visitor cannot mistake one door's code for another.

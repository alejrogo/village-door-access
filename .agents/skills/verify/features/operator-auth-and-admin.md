# Operator auth and Admin

An Operator signs in at `/login` with the shared Password (`acceso1a` in local dev when `ADMIN_PASSWORD` is unset), opens `/admin`, views today (`Hoy`) and lifetime (`Total`) Visit counts, rotates a Location's Access Code, inspects Access Code history and QR sticker, and signs out.

## Sub-features

- `auth-guard`: Unauthenticated `GET /admin` redirects to `/login`.
- `auth-reject`: Wrong Password on `/login` shows `Contraseña incorrecta.` without setting an Admin cookie.
- `auth-login`: Valid Password sets `HttpOnly` cookie `access_admin` and navigates to `/admin`.
- `admin-rotate`: Clicking `Rotar código` once prompts confirmation; clicking a second time rotates to a different four-digit code and appends to `Códigos` history.
- `admin-qr`: Expanding `Pegatina QR` renders an accessible SVG QR (`QR de <Location>`).
- `auth-logout`: Clicking `Salir` clears `access_admin` and returns to `/login`.

## How to get to it (user POV)

- Click `Gestión` in the header on `/` (routes to `/login` when signed out or `/admin` when signed in).
- Open `$BASE_URL/admin` directly while signed out (redirects to `/login`).

## Driving it with Playwright

Preconditions: `$VERIFY_ROOT/state.env` sourced and `doctor.sh` passing.

- **Unauthenticated redirect:** Open `$BASE_URL/admin` in a fresh browser context; assert URL ends with `/login` and heading `Gestión del acceso` is visible.
- **Wrong Password:** Fill `Contraseña` with `wrong-pass-99`, click `Entrar`, assert toast `Contraseña incorrecta.` appears and URL remains `/login`.
- **Valid sign-in:** Fill `Contraseña` with `acceso1a`, click `Entrar`, wait for heading level 1 `Gestión`, assert `Hoy:` and `Total:` counts render.
- **Code rotation + DB proof:** Read current code on `Acceso 1`, click `Rotar código` once (assert confirmation warning `El código anterior dejará de abrir la puerta.`), click `Rotar código` again, wait for `Código nuevo generado.`, assert displayed code changed, and verify in `psql` that `access_codes` has exactly one row with `ended_at IS NULL` matching `locations.current_code`.
- **QR sticker:** Click `Pegatina QR` and assert `[aria-label="QR de Acceso 1"]` SVG renders.
- **Sign-out:** Click `Salir`, assert URL returns to `/login`, then visit `$BASE_URL/admin` and confirm redirect back to `/login`.

## Gotchas

- Submitting 5 wrong Passwords from the same IP triggers the 15-minute login throttle; test at most 1 wrong Password before signing in cleanly (which clears the failure bucket).
- The confirmation state on `Rotar código` expires after 4 seconds.

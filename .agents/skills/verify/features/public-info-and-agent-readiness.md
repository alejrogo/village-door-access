# Public info and agent readiness

Public informational pages (`/about`, `/contact`, `/privacy`), error/404 handling, Markdown content negotiation (`Accept: text/markdown` + `Vary: Accept`), machine-readable discovery endpoints (`/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/.well-known/agent-skills/index.json`), and mobile layout integrity all work without JavaScript and without leaking any Access Code.

## Sub-features

- `trust-pages`: `/about`, `/contact`, and `/privacy` render Spanish SSR content with single `<h1>` and `>= 500` chars.
- `markdown-neg`: `GET /` with `Accept: text/markdown` returns `200`, `Content-Type: text/markdown`, `Vary: Accept`, and no Access Code; `Accept: text/html` returns `text/html` with `Vary: Accept`.
- `agent-404`: Unknown routes return HTTP `404` in HTML (`Página no encontrada`) and `404 text/markdown` linking `/llms.txt` and `/sitemap.xml` when `Accept: text/markdown` is sent.
- `discovery-files`: `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/index.md`, and `/.well-known/agent-skills/index.json` (with verified `sha256` digest) return `200`.
- `mobile-layout`: Viewport `390x844` has zero horizontal overflow (`scrollWidth <= clientWidth + 1`).

## How to get to it (user POV)

- Click `Acerca de`, `Contacto`, or `Privacidad` in the footer on any page.
- Request `/`, `/index.md`, `/llms.txt`, `/sitemap.xml`, `/robots.txt`, `/.well-known/agent-skills/index.json`, or an unknown path over HTTP.

## Driving it with Playwright and curl

Preconditions: `$VERIFY_ROOT/state.env` sourced and `doctor.sh` passing.

- **Footer trust links:** Click `Acerca de`, `Contacto`, and `Privacidad` from `$BASE_URL/`; assert each returns HTTP 200 and renders its `<h1>` heading.
- **HTML and Markdown 404:** Request `$BASE_URL/no-existe-verificacion` with `Accept: text/html` (assert HTTP 404 and `Página no encontrada`) and with `Accept: text/markdown` (assert HTTP 404, `Content-Type: text/markdown`, `Vary: Accept`, and `/llms.txt` link).
- **Discovery and negotiation:** Run `curl -i -H 'Accept: text/markdown' "$BASE_URL/"`, `curl -i "$BASE_URL/llms.txt"`, `curl -i "$BASE_URL/sitemap.xml"`, and `curl -i "$BASE_URL/.well-known/agent-skills/index.json"` and save responses under `$EVIDENCE_DIR/agent-readiness/`.
- **Mobile overflow:** Load `$BASE_URL/` at `390x844` in Playwright and assert `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`.

## Gotchas

- `scripts/access-flow.mjs` checks desktop flow and `390x844` mobile overflow in one run; run `is-agentic-local` `audit-localhost.mjs` alongside it to verify all discovery headers and SHA-256 digests.

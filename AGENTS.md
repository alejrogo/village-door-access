# Village door access

A Visitor records a Visit at a Location and then sees that Location's current Access Code. An Operator with the shared Password opens Admin.

Agents and code speak English. Spanish appears only in UI strings.

`pnpm test` enforces the product rules (`scripts/guardrails.test.mjs` and the domain tests). When a change breaks one, read its message before changing the test.

## Database

Development, testing, and verification must run against a local Docker PostgreSQL database (never a remote database). See `README.md` for setup.

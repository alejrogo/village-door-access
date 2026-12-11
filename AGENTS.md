# Village door access

A Visitor records a Visit at a Location and then sees that Location's current Access Code. An Operator with the shared Password opens Admin.

Agents and code speak English. Spanish appears only in UI strings.

`pnpm test` enforces the product rules (`scripts/guardrails.test.mjs` and the domain tests). When a change breaks one, read its message before changing the test.

## Neon

Open the database in the Neon console for this project. Do not use neon.new. Keep the Neon compute in the Vercel function region (`vercel.json`).

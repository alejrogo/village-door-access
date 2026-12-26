---
name: verify-formal
description: Formally verify Village Door Access database pooler/Vercel env safety, Operator session token cryptography and login throttling, Location selection and QR sticker safety, bounded Location/AccessCode/Visit lifecycle state machine, server-function auth boundaries, and Markdown Accept negotiation. Use when modifying src/env.ts, src/lib/access.rules.ts, src/lib/access.server.ts, src/lib/admin-session-token.ts, src/lib/location-search.ts, src/lib/location-qr.ts, src/lib/public-error.ts, src/lib/agent-readiness.ts, or prisma/schema.prisma.
---

# Formal verification for Village Door Access

Runs exhaustive finite-domain invariant checks and a bounded BFS state-machine model check directly against this repo's TypeScript modules using Node's native test runner (`pnpm verify:formal`). Zero external JVM or solver install is required, so developers and Origin CI run the exact same deterministic check in under a second.

## Sync record

- **Sync commit:** `PENDING_PR_HEAD` (update to the verified commit SHA whenever a covered file changes and the suite is re-verified).
- **Command:** `pnpm verify:formal`
- **Harness:** `formal/invariants.formal.mjs`

## Covered properties and files

1. **Database pooler and Vercel environment boundary (`src/env.ts`, `src/lib/admin-session-token.ts`)**
   - **Property:** `migrateDatabaseUrl` throws whenever `DATABASE_URL` targets a `-pooler` host without `DATABASE_URL_UNPOOLED` (even when `DIRECT_URL` is present) and otherwise selects `DATABASE_URL_UNPOOLED`, then `DIRECT_URL`, then `DATABASE_URL`. On Vercel (`VERCEL=1`), `isDemoPassword()` is always `false` and missing `ADMIN_PASSWORD` always throws; whenever `ADMIN_PASSWORD` is set, missing `ADMIN_SESSION_SECRET` always throws.
   - **Harm prevented:** Migrations hanging against a Neon transaction pooler, or production/preview deployments falling back to the public local demo Password.
   - **Bounds:** Exhaustive Cartesian products of 45 URL combinations and 36 `(VERCEL x ADMIN_PASSWORD x ADMIN_SESSION_SECRET)` environment states.

2. **Operator session cryptography and login throttling (`src/lib/admin-session-token.ts`, `src/lib/access.rules.ts`)**
   - **Property:** `verifyAdminToken` returns `true` if and only if token version is `v2`, expiry is in the future, signing Password and secret match, and MAC is unmodified. Login throttling blocks at `>= LOGIN_MAX_FAILURES` within `LOGIN_WINDOW_MS` and clears at window expiry or explicit clear. Password lengths outside `8..128` and Location names outside `2..40` are rejected.
   - **Harm prevented:** Expired, tampered, or pre-rotation Operator cookies granting Admin access, or brute-force bypass of the login throttle.
   - **Bounds:** Exhaustive 32-state token verification matrix, full throttle window transition trace, and exhaustive length sweeps `0..135` / `0..45`.

3. **Location selection, picker breakpoints, and QR sticker safety (`src/lib/location-search.ts`, `src/lib/access.rules.ts`, `src/lib/location-qr.ts`)**
   - **Property:** `pickPublicLocationId` never silently redirects an archived or unknown `?location=` sticker to another active door (`null` instead); `pickAdminLocationId` always honors any existing Location (including archived) and falls back to the first active Location. `locationPickerMode` switches to `select` at mobile `> 3` and desktop `> 6`. QR URLs carry only `?location=<id>` and never an Access Code.
   - **Harm prevented:** Visitors scanning an archived door sticker registering against the wrong physical door, or door Access Codes leaking into printed QR stickers.
   - **Bounds:** Exhaustive 40 states over all 8 archive bitmasks of 3 Locations x 5 requested IDs, plus 26 picker states.

4. **Bounded BFS Location / AccessCode / Visit lifecycle model (`src/lib/access.server.ts`, `src/lib/access.rules.ts`, `prisma/schema.prisma`)**
   - **Property:** Across all reachable action interleavings (`createLocation`, `archiveLocation`, `restoreLocation`, `rotateAccessCode`, `registerVisit`, `advanceTime`, `purgeExpiredVisits`), at least one active Location always exists, every Location has exactly one open `AccessCode` matching `currentCode`, `rotateAccessCode` refuses archived Locations and changes the code, `registerVisit` refuses archived Locations and is idempotent within 90 seconds, `purgeExpiredVisits` erases only expired rows without decrementing `visitCount`, and Locations / AccessCode history are never hard-deleted.
   - **Harm prevented:** Archiving the last active door, orphaned/duplicate open Access Codes, or RGPD visit erasure corrupting lifetime Visit counts.
   - **Bounds:** Exhaustive bounded BFS over up to 2 Locations, 3 codes, up to 2 Visits per Location, and 3 visit age buckets (up to 2,000 states).

5. **Operator server-function auth boundary and error sanitization (`src/lib/access.server.ts`, `src/lib/public-error.ts`)**
   - **Property:** Every exported `*Impl` in `src/lib/access.server.ts` outside the 5-item public allowlist invokes `requireAdmin()` as its first statement. `publicErrorMessage` replaces any error containing Prisma, DB, secret, password, stack, or errno markers with generic Spanish copy.
   - **Harm prevented:** Unauthenticated access to Admin mutations or leaking `DATABASE_URL` / secrets into SSR error responses.
   - **Bounds:** Full AST inspection of `src/lib/access.server.ts` and exhaustive sensitive-pattern sweep.

6. **Markdown content negotiation and zero Access Code leakage (`src/lib/agent-readiness.ts`)**
   - **Property:** `prefersMarkdown(accept)` returns `true` iff `text/markdown` has positive quality `>= text/html`. `appendVaryHeader` is idempotent. Every public Markdown/llms/skill/404 document has balanced code fences and zero 4-digit Access Code leaks.
   - **Harm prevented:** Serving raw Markdown to HTML browsers, dropping `Vary: Accept`, or leaking door codes in agent discovery endpoints.
   - **Bounds:** Exhaustive 72-state `(mdQ x htmlQ x headerOrder)` matrix and full public document scan.

## Out of scope

- Live PostgreSQL unique constraints, transaction isolation under concurrent database connections, Nitro/Vercel HTTP adapter behavior, and browser DOM rendering (covered by `pnpm test:postgres` and `.agents/skills/verify/SKILL.md`).

## Workflow when a covered file changes

1. Run `pnpm verify:formal`.
2. If a check fails, inspect the failing invariant against the covered TypeScript module:
   - If the code broke an unchanged promise, fix the code rather than weakening `formal/invariants.formal.mjs`.
   - If the promise changed intentionally, update `formal/invariants.formal.mjs` and this skill together, then prove the updated check catches a temporary break before reverting the break.
3. Update **Sync commit** above only after confirming `formal/invariants.formal.mjs` describes the code at the verified commit.

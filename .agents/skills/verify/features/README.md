# Village Door Access verification map

This directory is the maintained source for verifying every user-facing and Operator-facing feature of Village Door Access. Read this index before driving the app, then follow each feature file.

## Baseline preconditions

- Launch an isolated verification server with `.agents/skills/verify/scripts/launch.sh` against local Docker Postgres (`village-door-access-pg-verify`).
- Run `VERIFY_ROOT="$VERIFY_ROOT" .agents/skills/verify/scripts/doctor.sh` before the first drive and after any failed drive.
- Never drive an instance not started by this verification run and never point at a remote database.

## Driving conventions

- Prefer ARIA roles and accessible names over CSS selectors.
- Capture both the action and the observable end state (screenshots, HTTP headers/status, and `psql` reads on `village-door-access-pg-verify`).
- Clean up temporary Locations created during tests or keep test data clearly labeled; never delete `$VERIFY_ROOT/evidence`.

## Features

- [Visitor Visit and Access Code](./visitor-visit-and-code.md) covers Location selection, Visit registration, Access Code reveal and copy, honeypot/validation errors, 90s duplicate idempotence, stale QR sticker handling, and RGPD notice.
- [Operator auth and Admin](./operator-auth-and-admin.md) covers `/login` authentication, `/admin` protection, Hoy and lifetime Total counts, two-click Access Code rotation, code history, QR sticker card, and sign-out.
- [Location lifecycle and DB migrations](./location-lifecycle-and-db.md) covers creating, renaming, archiving, last-active refusal, restoring Locations, and verifying PostgreSQL rows and `_prisma_migrations`.
- [Public info and agent readiness](./public-info-and-agent-readiness.md) covers `/about`, `/contact`, `/privacy`, 404 pages, Markdown `Accept` negotiation with `Vary: Accept`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, `/.well-known/agent-skills/index.json`, and mobile viewport overflow.

# Contributing

Thanks for helping. This repo is Village door access, an open-source door-access app for a village site. Issues and pull requests live on [GitHub](https://github.com/differentgrowth/village-door-access).

## Before you write code

1. Use the domain terms in issues, commits, tests, and identifiers: Location, Visit, Access Code, Password, Visitor, Operator, Admin. Do not call a Location a gym, site, or door-record. Forbidden synonyms are the avoid-word list in `scripts/guardrails.test.mjs`.
2. Product rules are tests: `scripts/guardrails.test.mjs` and the domain tests in `scripts/`. A failing one says why the rule exists.
3. Open or claim an issue first for anything larger than a typo. Labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.

## Language

| Surface | Language |
| --- | --- |
| Visitor and Operator UI (labels, toasts, emails, `aria-*`) | Spanish |
| Code, comments, commits, issues, docs | English |

If a user-visible string is new, write it in Spanish. Everything else stays English.

## Dev setup

```sh
pnpm install
# Local Docker Postgres: copy DATABASE_URL from .env.example into .env.development.local
pnpm db:migrate
pnpm dev
```

Do not commit a `.env`. Local Docker uses `.env.development.local` (gitignored; Vite, Prisma, and tests load it). Or export `DATABASE_URL` (Neon or local Postgres). Local Admin uses the demo Password `acceso1a` when `ADMIN_PASSWORD` is unset.

Before you push:

```sh
pnpm typecheck
pnpm check
pnpm test
```

`pnpm build` must stay green (Vercel runs it).

## How to change things

If you introduce or rename a domain term, update identifiers, tests, and the avoid-word list in `scripts/guardrails.test.mjs`.

## Commits and pull requests

- Commits: [Conventional Commits](https://www.conventionalcommits.org/) — `type(scope): description` (for example `feat(access): archive Location from Admin`).
- One pull request, one job. Point at the issue it closes.
- Fill in `.github/pull_request_template.md`.
- Do not commit `.env`, `node_modules`, screenshots, or secrets.

## Conduct

Be kind. See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

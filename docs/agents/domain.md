# Domain Docs

Single-context repo. The glossary is `GLOSSARY.md` at the root. Use its terms in issues, tests, and identifiers, and avoid the synonyms it lists.

Decisions are enforced in code, not in ADR files: `scripts/guardrails.test.mjs` and the domain tests under `scripts/`. If a ticket contradicts one of those tests, surface the test and its message instead of editing it to pass.

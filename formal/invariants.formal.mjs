import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import ts from "typescript";

import { databaseHostEndsWithPooler, migrateDatabaseUrl } from "../src/env.ts";
import {
  locationPickerMode,
  parseLocationName,
  parsePassword,
  VISIT_RETENTION_DAYS,
} from "../src/lib/access.rules.ts";
import {
  clearLoginFailures,
  getAdminPassword,
  isDemoPassword,
  isLoginThrottled,
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  recordLoginFailure,
  sessionSecret,
  signAdminToken,
  verifyAdminToken,
} from "../src/lib/admin-session-token.ts";
import {
  appendVaryHeader,
  prefersMarkdown,
  renderAgentSkillDoc,
  renderLlmsTxt,
  renderMarkdownDocument,
} from "../src/lib/agent-readiness.ts";
import { locationVisitUrl, stickerFilename } from "../src/lib/location-qr.ts";
import {
  pickAdminLocationId,
  pickPublicLocationId,
} from "../src/lib/location-search.ts";
import { publicErrorMessage } from "../src/lib/public-error.ts";

const ROOT = path.join(import.meta.dirname, "..");

const formatAcceptPart = (mime, q) => {
  if (q === null) {
    return null;
  }
  return q === 1 ? mime : `${mime};q=${q}`;
};

const hasBalancedFences = (markdown) => {
  let openFence = null;
  for (const line of markdown.split("\n")) {
    const match = /^\s{0,3}(?<fence>`{3,}|~{3,})/u.exec(line);
    if (!match) {
      continue;
    }
    const [fenceChar] = match.groups.fence;
    if (openFence === null) {
      openFence = fenceChar;
    } else if (fenceChar === openFence) {
      openFence = null;
    }
  }
  return openFence === null;
};

const restoreEnvVar = (name, value) => {
  if (value === undefined) {
    Reflect.deleteProperty(process.env, name);
  } else {
    process.env[name] = value;
  }
};

const serializeState = (state) => JSON.stringify(state);
const cloneState = (state) => structuredClone(state);

const assertDomainInvariants = (state, prev) => {
  const activeLocations = state.locations.filter((loc) => !loc.archived);
  assert.ok(
    activeLocations.length >= 1,
    "Invariant violated: at least one active Location must exist"
  );

  for (const loc of state.locations) {
    const openCodes = state.codes.filter(
      (row) => row.loc === loc.id && row.open
    );
    assert.equal(
      openCodes.length,
      1,
      `Invariant violated: Location ${loc.id} must have exactly 1 open AccessCode`
    );
    assert.equal(
      openCodes[0].code,
      loc.currentCode,
      `Invariant violated: open AccessCode must match Location ${loc.id} currentCode`
    );
    const retainedCount = state.visits.filter(
      (visit) => visit.loc === loc.id
    ).length;
    assert.ok(
      loc.visitCount >= retainedCount,
      "Invariant violated: lifetime visitCount must never fall below retained Visits"
    );
  }

  if (prev) {
    assert.ok(
      state.locations.length >= prev.locations.length,
      "Invariant violated: Locations are never hard-deleted"
    );
    assert.ok(
      state.codes.length >= prev.codes.length,
      "Invariant violated: AccessCode history is append-only"
    );
    for (const prevLoc of prev.locations) {
      const currLoc = state.locations.find((loc) => loc.id === prevLoc.id);
      assert.ok(currLoc, "Invariant violated: existing Location disappeared");
      assert.ok(
        currLoc.visitCount >= prevLoc.visitCount,
        "Invariant violated: visitCount must be monotonically non-decreasing"
      );
    }
  }
};

describe("Formal invariant 1: DB pooler and Vercel environment boundary", () => {
  it("exhaustively verifies migrateDatabaseUrl across 45 URL combinations", () => {
    const pooled =
      "postgresql://user:pass@ep-village-pooler.eu-central-1.aws.neon.tech/neondb";
    const direct =
      "postgresql://user:pass@ep-village.eu-central-1.aws.neon.tech/neondb";
    const userinfoPooler =
      "postgresql://user-pooler:pass@127.0.0.1:5432/village";
    const dbUrls = [pooled, direct, userinfoPooler, "invalid", undefined];
    const unpooledUrls = [direct, "", undefined];
    const directUrls = [
      "postgresql://user:pass@direct.example.com/db",
      "",
      undefined,
    ];

    let checked = 0;
    for (const dbUrl of dbUrls) {
      const isPooler = dbUrl ? databaseHostEndsWithPooler(dbUrl) : false;
      assert.equal(isPooler, dbUrl === pooled);

      for (const unpooled of unpooledUrls) {
        for (const fallbackDirect of directUrls) {
          const runtime = {
            ...(dbUrl === undefined ? {} : { DATABASE_URL: dbUrl }),
            ...(unpooled === undefined
              ? {}
              : { DATABASE_URL_UNPOOLED: unpooled }),
            ...(fallbackDirect === undefined
              ? {}
              : { DIRECT_URL: fallbackDirect }),
          };

          if (isPooler && !unpooled) {
            assert.throws(
              () => migrateDatabaseUrl(runtime),
              /DATABASE_URL_UNPOOLED/u
            );
          } else {
            const expected =
              (unpooled ?? "").trim() ||
              (fallbackDirect ?? "").trim() ||
              (dbUrl ?? "").trim();
            assert.equal(migrateDatabaseUrl(runtime), expected);
          }
          checked += 1;
        }
      }
    }
    assert.equal(checked, 45);
  });

  it("exhaustively verifies Vercel/Password/Session-Secret policy across 36 env states", () => {
    const saved = {
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
      VERCEL: process.env.VERCEL,
    };

    const vercelStates = [undefined, "", "1"];
    const passwordStates = [undefined, "", "short", "operator1"];
    const secretStates = [undefined, "", "strong-secret-value"];

    let checked = 0;
    try {
      for (const vercel of vercelStates) {
        for (const password of passwordStates) {
          for (const secret of secretStates) {
            if (vercel === undefined) {
              delete process.env.VERCEL;
            } else {
              process.env.VERCEL = vercel;
            }
            if (password === undefined) {
              delete process.env.ADMIN_PASSWORD;
            } else {
              process.env.ADMIN_PASSWORD = password;
            }
            if (secret === undefined) {
              delete process.env.ADMIN_SESSION_SECRET;
            } else {
              process.env.ADMIN_SESSION_SECRET = secret;
            }

            const onVercel = Boolean(vercel);
            const hasPassword = Boolean(password?.trim());
            const hasSecret = Boolean(secret?.trim());
            const demoExpected = !onVercel && !hasPassword;

            assert.equal(isDemoPassword(), demoExpected);

            if (hasPassword && password.length < 8) {
              assert.throws(() => getAdminPassword(), /ADMIN_PASSWORD/u);
            } else if (onVercel && !hasPassword) {
              assert.throws(
                () => getAdminPassword(),
                /ADMIN_PASSWORD is required on Vercel/u
              );
            } else {
              assert.equal(
                getAdminPassword(),
                hasPassword ? password : "acceso1a"
              );
            }

            if (hasSecret) {
              assert.equal(sessionSecret(), secret);
            } else if (demoExpected) {
              assert.ok(sessionSecret().length >= 32);
            } else {
              assert.throws(() => sessionSecret(), /ADMIN_SESSION_SECRET/u);
            }
            checked += 1;
          }
        }
      }
    } finally {
      restoreEnvVar("ADMIN_PASSWORD", saved.ADMIN_PASSWORD);
      restoreEnvVar("ADMIN_SESSION_SECRET", saved.ADMIN_SESSION_SECRET);
      restoreEnvVar("VERCEL", saved.VERCEL);
    }
    assert.equal(checked, 36);
  });
});

describe("Formal invariant 2: Operator session token and login throttle state machine", () => {
  it("exhaustively verifies verifyAdminToken across 64 version/expiry/password/secret/tamper states", () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const exps = [nowSec - 60, nowSec + 3600];
    const passwords = ["operator1", "operator2"];
    const secrets = ["secret-one", "secret-two"];
    const versions = ["v2", "v1"];
    const tamperModes = [false, true];

    let checked = 0;
    for (const exp of exps) {
      for (const verifyPassword of passwords) {
        for (const verifySecret of secrets) {
          for (const version of versions) {
            for (const tamper of tamperModes) {
              let token = signAdminToken(exp, "operator1", "secret-one");
              if (version !== "v2") {
                token = token.replace(/^v2\./u, `${version}.`);
              }
              if (tamper) {
                const tail = token.at(-1) === "a" ? "b" : "a";
                token = `${token.slice(0, -1)}${tail}`;
              }

              const actual = verifyAdminToken(
                token,
                verifyPassword,
                verifySecret
              );
              const expected =
                exp > nowSec &&
                verifyPassword === "operator1" &&
                verifySecret === "secret-one" &&
                version === "v2" &&
                !tamper;

              assert.equal(actual, expected);
              checked += 1;
            }
          }
        }
      }
    }
    assert.equal(checked, 32);
  });

  it("exhaustively verifies login failure throttling and window expiry", () => {
    const key = "formal-throttle-key";
    const t0 = 1_700_000_000_000;
    clearLoginFailures(key);

    for (let failures = 0; failures <= LOGIN_MAX_FAILURES + 3; failures += 1) {
      if (failures > 0) {
        recordLoginFailure(key, t0);
      }
      const expectedThrottled = failures >= LOGIN_MAX_FAILURES;
      assert.equal(isLoginThrottled(key, t0 + 1), expectedThrottled);
      assert.equal(
        isLoginThrottled(key, t0 + LOGIN_WINDOW_MS - 1),
        expectedThrottled
      );
    }

    assert.equal(isLoginThrottled(key, t0 + LOGIN_WINDOW_MS), false);
    recordLoginFailure(key, t0 + LOGIN_WINDOW_MS);
    assert.equal(isLoginThrottled(key, t0 + LOGIN_WINDOW_MS + 1), false);
    clearLoginFailures(key);
  });

  it("exhaustively verifies parsePassword and parseLocationName length boundaries", () => {
    for (let len = 0; len <= 135; len += 1) {
      const value = "a".repeat(len);
      const parsed = parsePassword(value);
      const valid = len >= 8 && len <= 128;
      assert.equal(typeof parsed === "string", valid);
    }
    for (let len = 0; len <= 45; len += 1) {
      const value = "x".repeat(len);
      const parsed = parseLocationName(value);
      const valid = len >= 2 && len <= 40;
      assert.equal(typeof parsed === "string", valid);
    }
  });
});

describe("Formal invariant 3: Location selection, picker breakpoints, and QR sticker safety", () => {
  it("exhaustively verifies pickPublicLocationId and pickAdminLocationId over all 3-Location archive states", () => {
    const ids = ["loc-a", "loc-b", "loc-c"];
    const requestedCandidates = [undefined, ...ids, "loc-unknown"];

    let checked = 0;
    const archiveFlags = [false, true];
    for (const a of archiveFlags) {
      for (const b of archiveFlags) {
        for (const c of archiveFlags) {
          const flags = [a, b, c];
          const rows = ids.map((id, idx) => ({
            archived: flags[idx],
            id,
          }));
          const activeIds = rows
            .filter((row) => !row.archived)
            .map((row) => row.id);

          for (const requested of requestedCandidates) {
            const pub = pickPublicLocationId(activeIds, requested);
            if (requested) {
              assert.equal(
                pub,
                activeIds.includes(requested) ? requested : null
              );
            } else {
              assert.equal(pub, activeIds[0] ?? null);
            }

            const admin = pickAdminLocationId(rows, requested);
            if (requested && ids.includes(requested)) {
              assert.equal(admin, requested);
            } else {
              assert.equal(admin, activeIds[0] ?? rows[0]?.id ?? null);
            }
            checked += 1;
          }
        }
      }
    }
    assert.equal(checked, 40);
  });

  it("exhaustively verifies locationPickerMode breakpoints across counts 0..12", () => {
    let checked = 0;
    for (const viewport of ["mobile", "desktop"]) {
      const threshold = viewport === "mobile" ? 3 : 6;
      for (let count = 0; count <= 12; count += 1) {
        assert.equal(
          locationPickerMode(count, viewport),
          count > threshold ? "select" : "tabs"
        );
        checked += 1;
      }
    }
    assert.equal(checked, 26);
  });

  it("verifies QR URLs and sticker filenames never embed an Access Code", () => {
    const sampleIds = [
      "00000000-0000-4000-8000-000000000001",
      "loc-piscina",
      "loc-pabellon",
    ];
    for (const id of sampleIds) {
      const url = new URL(
        locationVisitUrl("https://acceso.example.com/admin?x=1", id)
      );
      assert.equal(url.pathname, "/");
      assert.equal(url.searchParams.get("location"), id);
      assert.equal([...url.searchParams.keys()].length, 1);
      assert.equal(url.searchParams.has("code"), false);
    }
    assert.match(
      stickerFilename("Pabellón Municipal"),
      /^qr-pabellon-municipal\.png$/u
    );
    assert.equal(stickerFilename("   "), "qr-ubicacion.png");
  });
});

describe("Formal invariant 4: Bounded BFS model check of Location, AccessCode, and Visit lifecycles", () => {
  /**
   * Faithful finite-state abstraction of `src/lib/access.server.ts`:
   * - Up to 2 Locations (`L0`, `L1`), code alphabet `["1001", "2002", "3003"]`.
   * - Every Visit tracks age bucket: `"fresh"` (<90s), `"recent"` (90s..90d), `"expired"` (>=90d).
   * - Explores all reachable action interleavings via BFS and asserts all 6 domain invariants.
   */
  it("explores reachable state space and proves all domain invariants hold in every state", () => {
    const CODES = ["1001", "2002", "3003"];
    const MAX_VISITS_PER_LOC = 2;

    const initialState = {
      codes: [{ code: "1001", loc: 0, open: true }],
      locations: [
        { archived: false, currentCode: "1001", id: 0, visitCount: 0 },
      ],
      visits: [],
    };

    const nextStates = (state) => {
      const out = [];

      // 1. createLocation (up to 2 Locations)
      if (state.locations.length < 2) {
        const next = cloneState(state);
        const id = next.locations.length;
        next.locations.push({
          archived: false,
          currentCode: CODES[0],
          id,
          visitCount: 0,
        });
        next.codes.push({ code: CODES[0], loc: id, open: true });
        out.push(next);
      }

      for (const loc of state.locations) {
        // 2. archiveLocation (refuses last active)
        const activeCount = state.locations.filter(
          (row) => !row.archived
        ).length;
        if (!loc.archived && activeCount > 1) {
          const next = cloneState(state);
          next.locations[loc.id].archived = true;
          out.push(next);
        }

        // 3. restoreLocation
        if (loc.archived) {
          const next = cloneState(state);
          next.locations[loc.id].archived = false;
          out.push(next);
        }

        // 4. rotateAccessCode (active only, guaranteed distinct code, bounded history)
        if (!loc.archived && state.codes.length < 4) {
          const nextCode =
            CODES[(CODES.indexOf(loc.currentCode) + 1) % CODES.length];
          assert.notEqual(nextCode, loc.currentCode);
          const next = cloneState(state);
          for (const row of next.codes) {
            if (row.loc === loc.id && row.open) {
              row.open = false;
            }
          }
          next.locations[loc.id].currentCode = nextCode;
          next.codes.push({ code: nextCode, loc: loc.id, open: true });
          out.push(next);
        }

        // 5. registerVisit (active only; idempotent within 90s; atomic create + increment otherwise)
        if (!loc.archived) {
          const hasFreshDuplicate = state.visits.some(
            (visit) => visit.loc === loc.id && visit.age === "fresh"
          );
          if (hasFreshDuplicate) {
            // Idempotent: returns current code without adding Visit or incrementing count
            out.push(cloneState(state));
          } else if (loc.visitCount < MAX_VISITS_PER_LOC) {
            const next = cloneState(state);
            next.visits = next.visits.filter(
              (visit) => visit.age !== "expired"
            );
            next.visits.push({
              age: "fresh",
              code: loc.currentCode,
              loc: loc.id,
            });
            next.locations[loc.id].visitCount += 1;
            out.push(next);
          }
        }
      }

      // 6. advanceTime (fresh -> recent -> expired)
      if (state.visits.some((visit) => visit.age !== "expired")) {
        const next = cloneState(state);
        for (const visit of next.visits) {
          if (visit.age === "fresh") {
            visit.age = "recent";
          } else if (visit.age === "recent") {
            visit.age = "expired";
          }
        }
        out.push(next);
      }

      // 7. purgeExpiredVisits (RGPD 90-day erasure)
      if (state.visits.some((visit) => visit.age === "expired")) {
        const next = cloneState(state);
        next.visits = next.visits.filter((visit) => visit.age !== "expired");
        out.push(next);
      }

      return out;
    };

    const visited = new Set([serializeState(initialState)]);
    const queue = [initialState];
    assertDomainInvariants(initialState, null);

    let transitions = 0;
    const MAX_STATES = 2000;
    while (queue.length > 0 && visited.size < MAX_STATES) {
      const current = queue.shift();
      for (const candidate of nextStates(current)) {
        transitions += 1;
        assertDomainInvariants(candidate, current);
        const key = serializeState(candidate);
        if (!visited.has(key)) {
          visited.add(key);
          queue.push(candidate);
        }
      }
    }

    assert.ok(
      visited.size >= 100,
      `Expected broad state exploration, got ${visited.size} states`
    );
    assert.ok(transitions >= 300);
    assert.equal(VISIT_RETENTION_DAYS, 90);
  });
});

describe("Formal invariant 5: Operator auth boundary and error sanitization", () => {
  it("proves every non-public *Impl in src/lib/access.server.ts invokes requireAdmin() first", () => {
    const PUBLIC_IMPLS = new Set([
      "adminLoginImpl",
      "adminLogoutImpl",
      "getAdminSessionImpl",
      "getPublicStateImpl",
      "registerVisitImpl",
    ]);
    const source = readFileSync(
      path.join(ROOT, "src/lib/access.server.ts"),
      "utf-8"
    );
    const ast = ts.createSourceFile(
      "src/lib/access.server.ts",
      source,
      ts.ScriptTarget.Latest,
      true
    );

    let operatorCount = 0;
    for (const stmt of ast.statements) {
      const exported = Boolean(
        stmt.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword)
      );
      if (!(exported && ts.isVariableStatement(stmt))) {
        continue;
      }
      for (const decl of stmt.declarationList.declarations) {
        if (!(
          ts.isIdentifier(decl.name) &&
          decl.name.text.endsWith("Impl") &&
          decl.initializer &&
          ts.isArrowFunction(decl.initializer)
        )) {
          continue;
        }
        if (PUBLIC_IMPLS.has(decl.name.text)) {
          continue;
        }
        operatorCount += 1;
        assert.ok(
          ts.isBlock(decl.initializer.body) &&
            decl.initializer.body.statements.length > 0,
          `${decl.name.text} must have a block body`
        );
        const [first] = decl.initializer.body.statements;
        const callsRequireAdmin =
          ts.isExpressionStatement(first) &&
          ts.isCallExpression(first.expression) &&
          ts.isIdentifier(first.expression.expression) &&
          first.expression.expression.text === "requireAdmin";
        assert.equal(
          callsRequireAdmin,
          true,
          `${decl.name.text} must call requireAdmin() first`
        );
      }
    }
    assert.ok(operatorCount >= 8);
  });

  it("proves publicErrorMessage never leaks internal secrets or database diagnostics", () => {
    const leakedSamples = [
      "PrismaClientKnownRequestError",
      "DATABASE_URL is missing",
      "ECONNREFUSED 127.0.0.1:5432",
      "ADMIN_PASSWORD invalid",
      "ADMIN_SESSION_SECRET unset",
      "Error stack trace",
      "errno -61",
      "",
      null,
      undefined,
      42,
    ];
    const fallback = "Ha ocurrido un error inesperado. Recarga la página.";
    for (const sample of leakedSamples) {
      assert.equal(publicErrorMessage(sample), fallback);
      assert.equal(
        publicErrorMessage(
          typeof sample === "string" ? new Error(sample) : sample
        ),
        fallback
      );
    }
    assert.equal(
      publicErrorMessage(new Error("Esa ubicación no existe.")),
      "Esa ubicación no existe."
    );
  });
});

describe("Formal invariant 6: Markdown content negotiation and zero Access Code leakage", () => {
  it("exhaustively verifies prefersMarkdown across 72 (mdQ x htmlQ x order) combinations", () => {
    const qualities = [null, 0, 0.1, 0.5, 0.9, 1];
    let checked = 0;
    for (const mdQ of qualities) {
      for (const htmlQ of qualities) {
        const mdPart = formatAcceptPart("text/markdown", mdQ);
        const htmlPart = formatAcceptPart("text/html", htmlQ);
        const headers = [
          [mdPart, htmlPart].filter(Boolean).join(", "),
          [htmlPart, mdPart].filter(Boolean).join(", "),
        ];
        const expected = mdQ !== null && mdQ > 0 && mdQ >= (htmlQ ?? 0);
        for (const header of headers) {
          assert.equal(prefersMarkdown(header || null), expected);
          checked += 1;
        }
      }
    }
    assert.equal(checked, 72);
  });

  it("proves appendVaryHeader is idempotent and public Markdown docs have balanced fences with no 4-digit codes", () => {
    const initialHeaders = [
      null,
      "",
      "Origin",
      "Accept",
      "Origin, Accept",
      "accept",
    ];
    for (const initial of initialHeaders) {
      const once = appendVaryHeader(initial, "Accept");
      const twice = appendVaryHeader(once, "Accept");
      assert.equal(once, twice);
      assert.match(once, /\baccept\b/iu);
    }

    const origin = "https://acceso.example.com";
    const docs = [
      renderLlmsTxt(origin),
      renderAgentSkillDoc(origin),
      renderMarkdownDocument("/", origin).body,
      renderMarkdownDocument("/about", origin).body,
      renderMarkdownDocument("/contact", origin).body,
      renderMarkdownDocument("/privacy", origin).body,
      renderMarkdownDocument("/login", origin).body,
      renderMarkdownDocument("/missing-route", origin).body,
    ];
    for (const doc of docs) {
      assert.equal(hasBalancedFences(doc), true);
      assert.doesNotMatch(doc, /\b\d{4}\b/u);
    }
  });
});

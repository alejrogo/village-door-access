import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import ts from "typescript";

const root = path.join(import.meta.dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf-8");
const tracked = execFileSync("git", ["ls-files"], {
  cwd: root,
  encoding: "utf-8",
})
  .split("\n")
  .filter((file) => file && existsSync(path.join(root, file)));
const sources = tracked.filter(
  (file) =>
    file.startsWith("src/") &&
    /\.(?:ts|tsx)$/u.test(file) &&
    !file.endsWith(".gen.ts")
);

// Applied migrations are history: Prisma will not re-run an edited file, so
// production and a fresh database would silently differ. Add a new migration.
const appliedMigrations = {
  "prisma/migrations/0001_schema/migration.sql":
    "6761ab2dc73d1b590a59cf5e85251b19613b48abec314dc8c193f9fc7fb0228d",
};

// Server functions any Visitor may call. Everything else is Operator-only.
const publicServerImpls = new Set([
  "adminLoginImpl",
  "adminLogoutImpl",
  "getAdminSessionImpl",
  "getPublicStateImpl",
  "registerVisitImpl",
]);

// Domain synonyms that are never correct as code identifiers.
const avoidedIdentifierWords = new Map([
  ["attendance", "Visit"],
  ["backoffice", "Admin"],
  ["checkin", "Visit"],
  ["customer", "Visitor"],
  ["dashboard", "Admin"],
  ["gym", "Location"],
  ["member", "Visitor"],
  ["otp", "Access Code"],
  ["pin", "Access Code or Password"],
  ["socio", "Visitor"],
  ["tally", "Visit count"],
  ["venue", "Location"],
]);

test("one agent instruction file: AGENTS.md", () => {
  const extra = tracked.filter((file) =>
    /^(?:AGENTS\..+\.md|CLAUDE\.md|GEMINI\.md|AGENTS\.override\.md)$/u.test(
      path.basename(file)
    )
  );
  assert.deepEqual(extra, [], "Put agent instructions in AGENTS.md only.");
});

test("no env file with secrets is tracked", () => {
  const envFiles = tracked.filter(
    (file) =>
      /^\.env(?:\..+)?$/u.test(path.basename(file)) &&
      path.basename(file) !== ".env.example"
  );
  assert.deepEqual(
    envFiles,
    [],
    "Secrets live in the host env or .env.development.local (gitignored)."
  );
});

test("the local demo Password is not imported by client modules", () => {
  assert.doesNotMatch(
    read("src/lib/access.rules.ts"),
    /DEMO_PASSWORD/u,
    "Keep the local demo Password in admin-session-token.ts, which client components must not import."
  );
  assert.doesNotMatch(
    read("src/components/location-picker.tsx"),
    /admin-session-token|DEMO_PASSWORD/u
  );
});

test("Admin stays one shared Password: no auth platform, no per-person accounts", () => {
  const pkg = JSON.parse(read("package.json"));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const authDeps = deps.filter((name) =>
    /^(?:better-auth|next-auth|passport|@auth\/|@better-auth\/|@clerk\/|lucia)/u.test(
      name
    )
  );
  assert.deepEqual(
    authDeps,
    [],
    "Admin is the shared Password (src/lib/admin-session.server.ts), chosen so a village tablet survives a town hall handover. Do not add Better Auth, Google, or X sign-in."
  );
  const authRoutes = tracked.filter((file) =>
    /^src\/routes\/api[./]/u.test(file)
  );
  assert.deepEqual(
    authRoutes,
    [],
    "Do not mount /api/auth/*. Gate Operator code with requireAdmin()."
  );
  const schema = read("prisma/schema.prisma");
  assert.doesNotMatch(
    schema,
    /^model\s+(?:User|Account|Session|Operator)\b/mu,
    "There is no Operator record: whoever holds the Password is the Operator."
  );
});

const firstStatementCallsRequireAdmin = (body) => {
  if (!(body && ts.isBlock(body)) || body.statements.length === 0) {
    return false;
  }
  const [first] = body.statements;
  return (
    ts.isExpressionStatement(first) &&
    ts.isCallExpression(first.expression) &&
    ts.isIdentifier(first.expression.expression) &&
    first.expression.expression.text === "requireAdmin"
  );
};

const hasExportModifier = (node) =>
  Boolean(
    node.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword)
  );

test("every server function is Operator-only unless it is on the public list", () => {
  const serverSource = read("src/lib/access.server.ts");
  const ast = ts.createSourceFile(
    "src/lib/access.server.ts",
    serverSource,
    ts.ScriptTarget.Latest,
    true
  );
  const checked = [];
  const ungated = [];
  for (const stmt of ast.statements) {
    if (!hasExportModifier(stmt)) {
      continue;
    }
    if (
      ts.isFunctionDeclaration(stmt) &&
      stmt.name &&
      stmt.name.text.endsWith("Impl")
    ) {
      checked.push(stmt.name.text);
      if (
        !publicServerImpls.has(stmt.name.text) &&
        !firstStatementCallsRequireAdmin(stmt.body)
      ) {
        ungated.push(stmt.name.text);
      }
      continue;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text.endsWith("Impl") &&
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) ||
            ts.isFunctionExpression(decl.initializer))
        ) {
          checked.push(decl.name.text);
          if (
            !publicServerImpls.has(decl.name.text) &&
            !firstStatementCallsRequireAdmin(decl.initializer.body)
          ) {
            ungated.push(decl.name.text);
          }
        }
      }
    }
  }
  assert.ok(
    checked.length > publicServerImpls.size,
    "Expected Operator *Impl functions to be checked by this guardrail."
  );
  assert.deepEqual(
    ungated,
    [],
    "Call requireAdmin() first in Operator server functions, or add the function to publicServerImpls in this test if Visitors must reach it."
  );
  const serverFnFiles = sources.filter((file) =>
    read(file).includes("createServerFn(")
  );
  assert.deepEqual(
    serverFnFiles,
    ["src/lib/access.functions.ts"],
    "Declare server functions in src/lib/access.functions.ts and delegate to an *Impl in access.server.ts."
  );
  const handlers = read("src/lib/access.functions.ts")
    .split("createServerFn(")
    .slice(1);
  for (const handler of handlers) {
    assert.match(
      handler,
      /await import\("\.\/access\.server"\)[\s\S]*?\w+Impl\(/u
    );
  }
});

test("Locations and Access Code History are never hard-deleted", () => {
  const forbidden =
    /\.(?:location|accessCode)\.delete(?:Many)?\(|delete\s+from\s+(?:locations|access_codes)\b/iu;
  const offenders = sources.filter((file) => forbidden.test(read(file)));
  assert.deepEqual(
    offenders,
    [],
    "Archive a Location (archivedAt) instead: its Visits and Access Code History are the audit trail."
  );
});

test("schema changes go through Prisma migrations, not SQL in server code", () => {
  const ddl =
    /\b(?:create|alter|drop)\s+(?:table|index|column|type|schema)\b/iu;
  const offenders = sources.filter((file) => ddl.test(read(file)));
  assert.deepEqual(
    offenders,
    [],
    "Edit prisma/schema.prisma and add a migration under prisma/migrations/."
  );
});

test("applied migrations are never edited", () => {
  const onDisk = readdirSync(path.join(root, "prisma/migrations"), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `prisma/migrations/${entry.name}/migration.sql`);
  for (const file of onDisk) {
    const digest = createHash("sha256")
      .update(readFileSync(path.join(root, file)))
      .digest("hex");
    const expected = appliedMigrations[file];
    if (expected) {
      assert.equal(
        digest,
        expected,
        `${file} was already applied. Add a new migration instead.`
      );
    }
  }
  for (const file of Object.keys(appliedMigrations)) {
    assert.ok(
      onDisk.includes(file),
      `${file} was applied in production. Do not delete it.`
    );
  }
});

test("Add to Home Screen stays static: manifest and icon, no service worker", () => {
  assert.ok(existsSync(path.join(root, "public/manifest.webmanifest")));
  assert.ok(existsSync(path.join(root, "public/icon-180.png")));
  const rootRoute = read("src/routes/__root.tsx");
  assert.match(rootRoute, /rel: "manifest", href: "\/manifest\.webmanifest"/u);
  assert.match(rootRoute, /rel: "apple-touch-icon", href: "\/icon-180\.png"/u);
  const workers = tracked.filter(
    (file) =>
      /^public\/(?:__grok|.*(?:sw|service-worker)\.js$)/u.test(file) ||
      (/\.(?:ts|tsx|js|mjs)$/u.test(file) &&
        !file.startsWith("scripts/") &&
        /serviceWorker\.register|grokPwaPlugin/u.test(read(file)))
  );
  assert.deepEqual(
    workers,
    [],
    "No service worker: the PWA is public/manifest.webmanifest plus public/icon-180.png."
  );
});

test("the router renders errors through AppErrorComponent", () => {
  const routerAst = ts.createSourceFile(
    "src/router.tsx",
    read("src/router.tsx"),
    ts.ScriptTarget.Latest,
    true
  );
  let importsAppError = false;
  let setsDefaultErrorComponent = false;
  const visit = (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "@/lib/error-component" &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings) &&
      node.importClause.namedBindings.elements.some(
        (el) => el.name.text === "AppErrorComponent"
      )
    ) {
      importsAppError = true;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "createRouter" &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      for (const prop of node.arguments[0].properties) {
        if (
          ts.isPropertyAssignment(prop) &&
          ts.isIdentifier(prop.name) &&
          prop.name.text === "defaultErrorComponent" &&
          ts.isIdentifier(prop.initializer) &&
          prop.initializer.text === "AppErrorComponent"
        ) {
          setsDefaultErrorComponent = true;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(routerAst);
  assert.equal(
    importsAppError && setsDefaultErrorComponent,
    true,
    "AppErrorComponent (src/lib/error-component.tsx) keeps server details out of the page."
  );
});

test("startup.sh restarts the same dev server pnpm dev starts", () => {
  const devScript = JSON.parse(read("package.json")).scripts.dev;
  const devPort = /--port (?<port>\d+)/u.exec(devScript)?.groups?.port;
  const startup = read("startup.sh");
  assert.ok(devPort, "pnpm dev must name its port.");
  assert.match(startup, /^pnpm dev\b/mu);
  assert.match(
    startup,
    new RegExp(`127\\.0\\.0\\.1:${devPort}/`, "u"),
    "startup.sh must probe the pnpm dev port."
  );
});

test("origin.ci.ts stays aligned with packageManager and runs formal checks inside ci", () => {
  const { packageManager } = JSON.parse(read("package.json"));
  const ciConfig = read("origin.ci.ts");
  assert.ok(
    typeof packageManager === "string" && packageManager.startsWith("pnpm@"),
    "package.json must declare a pnpm packageManager."
  );
  assert.ok(
    ciConfig.includes(`corepack prepare ${packageManager} --activate`),
    `origin.ci.ts must prepare ${packageManager} to match package.json.`
  );
  assert.match(ciConfig, /\bci:\s*\{/u);
  assert.doesNotMatch(ciConfig, /\bformal:\s*\{/u);
  assert.match(ciConfig, /pnpm verify:formal/u);
  assert.match(ciConfig, /pnpm exec vite build/u);
});

test("paths and links in Markdown files point at files that exist", () => {
  const broken = [];
  for (const file of tracked.filter((name) => name.endsWith(".md"))) {
    const text = read(file);
    const links = [...text.matchAll(/\]\((?<link>[^)\s]+)\)/gu)].map(
      (match) => match.groups.link
    );
    for (const link of links) {
      if (/^(?:[a-z]+:|#)/iu.test(link)) {
        continue;
      }
      const target = path.join(root, path.dirname(file), link.split("#")[0]);
      if (!existsSync(target)) {
        broken.push(`${file}: ${link}`);
      }
    }
    for (const match of text.matchAll(
      /`(?<ref>[\w.-]+(?:\/[\w.$-]+)+\.\w+)`/gu
    )) {
      if (!existsSync(path.join(root, match.groups.ref))) {
        broken.push(`${file}: ${match.groups.ref}`);
      }
    }
  }
  assert.deepEqual(
    broken,
    [],
    "Fix or remove references to files that moved or were deleted."
  );
});

test("code identifiers avoid forbidden domain synonyms", () => {
  const offenders = [];
  for (const file of sources) {
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true
    );
    const visit = (node) => {
      if (ts.isIdentifier(node)) {
        const words = node.text
          .replaceAll(/(?<lower>[a-z0-9])(?=[A-Z])/gu, "$<lower> ")
          .toLowerCase()
          .split(/[\s_]+/u);
        for (const [avoid, term] of avoidedIdentifierWords) {
          if (
            words.includes(avoid) ||
            (avoid === "checkin" && words.join("").includes(avoid))
          ) {
            offenders.push(`${file}: ${node.text} (say ${term})`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  assert.deepEqual(offenders, [], "Rename to the domain term.");
});

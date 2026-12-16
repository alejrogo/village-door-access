/// <reference types="node" />
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { checkLintGuard } from "./check-lint-guard.mjs";

/** @type {string[]} */
const tempDirs = [];

const SCRIPT_PATH = realpathSync(
  new URL("check-lint-guard.mjs", import.meta.url)
);

const CLEAN_OXLINT_CONFIG = [
  'import { defineConfig } from "oxlint";',
  "export default defineConfig({",
  '  rules: { eqeqeq: "error", "func-style": ["error", "declaration"] },',
  "});",
  "",
].join("\n");

const fixture = {
  /**
   * @param {Record<string, string>} files - Repo-relative paths mapped to file contents.
   * @returns {string} Path to the created temporary repository.
   */
  createTempRepo: (files) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "canonical-lint-guard-"));
    tempDirs.push(dir);
    for (const [relativePath, content] of Object.entries(files)) {
      const fullPath = path.join(dir, relativePath);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, "utf-8");
    }
    return dir;
  },
};

await describe("checkLintGuard", async () => {
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  });

  await it("reports a violation when no oxlint config exists", () => {
    const dir = fixture.createTempRepo({
      "src/index.ts": "export const value = 1;\n",
    });

    const violations = checkLintGuard(dir);

    assert.equal(violations.length, 1);
    assert.equal(violations[0]?.file, "oxlint.config.mts");
    assert.equal(violations[0]?.line, 1);
  });

  await it("passes on clean error-only oxlint and oxfmt configs", () => {
    const dir = fixture.createTempRepo({
      "oxfmt.config.mts": [
        'import { defineConfig } from "oxfmt";',
        'import ultracite from "ultracite/oxfmt";',
        "export default defineConfig({",
        "  ...ultracite,",
        '  ignorePatterns: ["**/generated/**"],',
        "  sortTailwindcss: {",
        '    stylesheet: "./app/globals.css",',
        "  },",
        "});",
        "",
      ].join("\n"),
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "src/index.ts": "export const value = 1;\n",
    });

    assert.deepEqual(checkLintGuard(dir), []);
  });

  await it("rejects disabled or downgraded oxlint rules across rules, categories, and overrides", () => {
    const dir = fixture.createTempRepo({
      "oxlint.config.mts": [
        'import { defineConfig } from "oxlint";',
        "const config = {",
        '  categories: { correctness: "off", style: "warn" },',
        "  overrides: [",
        "    {",
        '      files: ["src/**/*.ts"],',
        "      rules: {",
        '        curly: ["allow"],',
        '        eqeqeq: [1, "always"],',
        '        "no-console": 0,',
        "      },",
        "    },",
        "  ],",
        "  recommended: false,",
        "  rules: {",
        '    "no-alert": ["off", {}] as const,',
        '    "prefer-const": "warn",',
        "  },",
        "} satisfies Record<string, unknown>;",
        "export default defineConfig(config);",
        "",
      ].join("\n"),
    });

    const violations = checkLintGuard(dir);

    assert.deepEqual(
      violations.map((item) => item.line),
      [3, 3, 8, 9, 10, 14, 16, 17]
    );
  });

  await it("resolves oxlint bindings, spreads, helper calls, and mapped overrides", () => {
    const dir = fixture.createTempRepo({
      "oxlint.config.mts": [
        'import { defineConfig } from "oxlint";',
        'const offLevel = "off";',
        "const eqeqeq = 0;",
        "const shared = { eqeqeq };",
        "function buildRules() {",
        '  return { "no-alert": offLevel };',
        "}",
        "function makeOverride(rules) {",
        '  return { files: ["a.ts"], rules };',
        "}",
        "export default defineConfig({",
        "  overrides: [",
        '    ...["x.ts"].map((file) => ({ files: [file], rules: { "no-eval": "warn" } })),',
        '    makeOverride({ "no-debugger": 1 }),',
        "  ],",
        "  rules: { ...shared, ...buildRules() },",
        "});",
        "",
      ].join("\n"),
    });

    const violations = checkLintGuard(dir);

    assert.deepEqual(
      violations.map((item) => item.line),
      [4, 6, 13, 14]
    );
  });

  await it("resolves same-name helper parameters, nested forwarding, and default initializers", () => {
    const dir = fixture.createTempRepo({
      "oxfmt.config.mts": [
        "const wrap = (cfg) => ({ ...cfg });",
        "const pass = (cfg) => cfg;",
        "const cfg = { semi: false };",
        "export default wrap(pass(cfg));",
        "",
      ].join("\n"),
      "oxlint.config.mts": [
        'import { defineConfig } from "oxlint";',
        "const wrap = (cfg) => ({ ...cfg });",
        "const pass = (cfg) => cfg;",
        'const defaultRules = { "no-alert": "warn" };',
        "const withDefaults = (rules = defaultRules) => ({ ...rules });",
        'const cfg = { eqeqeq: "off" };',
        "export default defineConfig({",
        "  rules: { ...wrap(pass(cfg)), ...withDefaults() },",
        "});",
        "",
      ].join("\n"),
    });

    const violations = checkLintGuard(dir);

    assert.deepEqual(
      violations.map((item) => `${item.file}:${String(item.line)}`),
      ["oxfmt.config.mts:3", "oxlint.config.mts:4", "oxlint.config.mts:6"]
    );
  });

  await it("isolates lexical helper scopes so inner locals neither hide nor clobber outer bindings", () => {
    const dirtyDir = fixture.createTempRepo({
      "oxfmt.config.mts": [
        "const cfg = { semi: false };",
        "function unrelatedHelper() {",
        "  const cfg = { semi: true };",
        "  return cfg;",
        "}",
        "export default cfg;",
        "",
      ].join("\n"),
      "oxlint.config.mts": [
        'import { defineConfig } from "oxlint";',
        'const base = { eqeqeq: "off" };',
        "function unrelatedHelper() {",
        "  const base = {};",
        "  return base;",
        "}",
        "export default defineConfig({ rules: base });",
        "",
      ].join("\n"),
    });
    const cleanDir = fixture.createTempRepo({
      "oxfmt.config.mts": [
        "const cfg = { semi: true };",
        "function uncalledHelper() {",
        "  const cfg = { semi: false };",
        "  return cfg;",
        "}",
        "export default cfg;",
        "",
      ].join("\n"),
      "oxlint.config.mts": [
        'import { defineConfig } from "oxlint";',
        'const base = { eqeqeq: "error" };',
        "function uncalledHelper() {",
        '  const base = { eqeqeq: "off" };',
        "  return base;",
        "}",
        "export default defineConfig({ rules: base });",
        "",
      ].join("\n"),
    });

    assert.deepEqual(
      checkLintGuard(dirtyDir).map(
        (item) => `${item.file}:${String(item.line)}`
      ),
      ["oxfmt.config.mts:1", "oxlint.config.mts:2"]
    );
    assert.deepEqual(checkLintGuard(cleanDir), []);
  });

  await it("checks nested workspace oxlint configs, JSONC configs, and rejects baseline files", () => {
    const dir = fixture.createTempRepo({
      "apps/web/oxlint.config.ts":
        'export default { rules: { "no-console": "off" } };\n',
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "packages/ui/.oxlintrc.jsonc": [
        "{",
        "  // JSONC comment",
        '  "rules": { "no-alert": 0 }',
        "}",
        "",
      ].join("\n"),
      "packages/ui/oxlint.baseline.json": "{}\n",
    });

    const violations = checkLintGuard(dir);

    assert.deepEqual(
      violations.map((item) => `${item.file}:${String(item.line)}`),
      [
        "apps/web/oxlint.config.ts:1",
        "packages/ui/.oxlintrc.jsonc:3",
        "packages/ui/oxlint.baseline.json:1",
      ]
    );
  });

  await it("rejects disabled oxfmt formatting/sorting keys and catch-all ignorePatterns", () => {
    const dir = fixture.createTempRepo({
      "oxfmt.config.mts": [
        "const disabled = false;",
        "const offMode = 'off';",
        "const semi = 0;",
        "export default {",
        "  bracketSpacing: false,",
        "  embeddedLanguageFormatting: offMode,",
        "  experimentalSortImports: false,",
        "  experimentalSortPackageJson: false,",
        "  experimentalTailwindcss: false,",
        '  ignorePatterns: ["*", "**", "**/*", "src/**", "app/**"],',
        "  insertFinalNewline: false,",
        "  jsdoc: false,",
        "  overrides: [",
        "    {",
        '      files: ["*.ts"],',
        "      options: { semi, sortPackageJson: false },",
        "    },",
        "  ],",
        "  sortImports: disabled,",
        '  sortTailwindcss: "off",',
        "};",
        "",
      ].join("\n"),
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
    });

    const violations = checkLintGuard(dir);

    assert.equal(violations.length, 16);
    assert.deepEqual(
      new Set(violations.map((item) => item.file)),
      new Set(["oxfmt.config.mts"])
    );
  });

  await it("checks JSON oxfmt configs including overrides options", () => {
    const dir = fixture.createTempRepo({
      ".oxfmtrc.json": JSON.stringify(
        {
          ignorePatterns: ["src/**"],
          overrides: [{ files: ["*.ts"], options: { sortImports: false } }],
          semi: false,
        },
        undefined,
        2
      ),
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
    });

    const violations = checkLintGuard(dir);

    assert.equal(violations.length, 3);
    assert.deepEqual(
      new Set(violations.map((item) => item.file)),
      new Set([".oxfmtrc.json"])
    );
  });

  await it("flags inline disable and rule-config comments across JS, TS, JSX, TSX, CSS, SCSS, HTML, MD, and MDX", () => {
    const dir = fixture.createTempRepo({
      "app/component.tsx": [
        "export function View(props: { label: string }) {",
        ["  const msg = `", "$", "{/* oxlint-disable */ props.label}`;"].join(
          ""
        ),
        "  return (",
        "    <div>",
        "      {/* prettier-ignore */}",
        "      <span>{msg}</span>",
        "    </div>",
        "  );",
        "}",
        "",
      ].join("\n"),
      "app/page.html": [
        "<!-- oxfmt-ignore -->",
        "<style>/* prettier-ignore */ .a { color: red; }</style>",
        "<script>// eslint-disable-next-line no-alert\nalert(1);</script>",
        "",
      ].join("\n"),
      "app/styles.css": "/* oxfmt-ignore-start */\n.a { color: red; }\n",
      "app/theme.scss": "// biome-ignore lint: reason\n.b { color: blue; }\n",
      "docs/guide.md": "# Title\n<!-- prettier-ignore-start -->\ntext\n",
      "docs/post.mdx": "# Post\n{/* oxfmt-ignore-file */}\n",
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "src/rules.ts": [
        '/* oxlint no-console: "off" */',
        "/* eslint eqeqeq: 0 */",
        "// eslint-disable-file",
        "// biome-ignore-all lint: reason",
        "export const ok = true;",
        "",
      ].join("\n"),
    });

    const violations = checkLintGuard(dir);

    assert.deepEqual(
      violations.map((item) => `${item.file}:${String(item.line)}`),
      [
        "app/component.tsx:2",
        "app/component.tsx:5",
        "app/page.html:1",
        "app/page.html:2",
        "app/page.html:3",
        "app/styles.css:1",
        "app/theme.scss:1",
        "docs/guide.md:2",
        "docs/post.mdx:2",
        "src/rules.ts:1",
        "src/rules.ts:2",
        "src/rules.ts:3",
        "src/rules.ts:4",
      ]
    );
  });

  await it("ignores disable text inside strings, regexes, JSX text, CSS strings, markdown fences, and inline code", () => {
    const dir = fixture.createTempRepo({
      "app/safe.tsx": [
        "const pattern = /oxlint-disable/u;",
        'const text = "// eslint-disable-next-line no-console";',
        [
          "const tpl = `/* prettier-ignore */ ",
          "$",
          "{String(pattern)}`;",
        ].join(""),
        "export function Safe() {",
        "  return <p>// oxlint-disable {text} {tpl}</p>;",
        "}",
        "",
      ].join("\n"),
      "app/styles.css": '.note::after { content: "/* prettier-ignore */"; }\n',
      "docs/readme.md": [
        "# Docs",
        "Use `<!-- prettier-ignore -->` only in examples.",
        "```html",
        "<!-- oxfmt-ignore -->",
        "```",
        "~~~md",
        "<!-- prettier-ignore -->",
        "~~~",
        "",
      ].join("\n"),
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "src/prose.ts": [
        "// Oxlint does not inherit env from extended presets.",
        "/* eslint note: this is prose, not a rule directive */",
        "export const ok = true;",
        "",
      ].join("\n"),
    });

    assert.deepEqual(checkLintGuard(dir), []);
  });

  await it("skips ignored directories and generated or vendored inline-check paths", () => {
    const dir = fixture.createTempRepo({
      ".next-e2e/server/chunk.js": "// eslint-disable\n",
      "app/(payload)/admin/page.tsx":
        "// oxlint-disable\nexport const a = 1;\n",
      "apps/web/.next-verify/server/chunk.js": "// oxlint-disable\n",
      "chrome/tech-db.js": "// eslint-disable\nexport const b = 1;\n",
      "dist/bundle.js": "// oxlint-disable\n",
      "node_modules/pkg/index.js": "// eslint-disable\n",
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "prisma/migrations/001/migration.ts": "// oxlint-disable\n",
      "public/ie-incompatible.html": "<!-- prettier-ignore -->\n",
      "src/generated/client.ts": "// oxlint-disable\n",
      "src/payload-types.ts": "// eslint-disable\n",
      "src/routeTree.gen.ts": "// oxlint-disable\n",
    });

    assert.deepEqual(checkLintGuard(dir), []);
  });

  await it("exits 0 on a clean repo and 1 with stderr output on a dirty repo via CLI", () => {
    const cleanDir = fixture.createTempRepo({
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "src/ok.ts": "export const ok = true;\n",
    });
    const dirtyDir = fixture.createTempRepo({
      "oxlint.config.mts": CLEAN_OXLINT_CONFIG,
      "src/bad.ts":
        "// oxlint-disable-next-line no-console\nexport const x = 1;\n",
    });

    const cleanRun = spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: cleanDir,
      encoding: "utf-8",
    });
    const dirtyRun = spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: dirtyDir,
      encoding: "utf-8",
    });

    assert.equal(cleanRun.status, 0);
    assert.equal(cleanRun.stderr, "");
    assert.equal(dirtyRun.status, 1);
    assert.match(dirtyRun.stderr, /src\/bad\.ts:1:/u);
  });
});

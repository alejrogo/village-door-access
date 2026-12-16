import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  checkInlineDisables,
  checkOxfmtConfigSource,
  checkOxlintConfigSource,
  checkRepoLintRules,
} from "./check-lint-rules.mjs";

const makeTempRepo = () => mkdtempSync(path.join(os.tmpdir(), "lint-guard-"));

test("rejects oxlint config rules turned off or downgraded to warn", () => {
  const source = `
    export default defineConfig({
      rules: {
        "no-console": "off",
        "eqeqeq": 0,
        "no-await-in-loop": ["off"],
        "prefer-const": "warn",
        "func-style": [1, "declaration"],
      },
      overrides: [
        {
          files: ["src/components/ui/**"],
          rules: {
            "shadcn/no-restyle": "off",
          },
        },
      ],
    });
  `;
  const violations = checkOxlintConfigSource("oxlint.config.ts", source);
  assert.equal(violations.length, 6);
  assert.ok(violations.some((msg) => msg.includes("no-console")));
  assert.ok(violations.some((msg) => msg.includes("eqeqeq")));
  assert.ok(violations.some((msg) => msg.includes("no-await-in-loop")));
  assert.ok(violations.some((msg) => msg.includes("prefer-const")));
  assert.ok(violations.some((msg) => msg.includes("func-style")));
  assert.ok(violations.some((msg) => msg.includes("shadcn/no-restyle")));
});

test("accepts clean default oxlint config with spread preset rules", () => {
  const source = `
    export default defineConfig({
      extends: [core, react, tanstack, shadcn],
      rules: {
        ...tailwind.rules,
      },
    });
  `;
  assert.deepEqual(checkOxlintConfigSource("oxlint.config.ts", source), []);
});

test("rejects oxfmt config that disables formatting features or ignores source/markdown extensions", () => {
  const source = `
    export default defineConfig({
      ...ultracite,
      sortImports: false,
      sortTailwindcss: false,
      sortPackageJson: false,
      ignorePatterns: [
        ...ultracite.ignorePatterns,
        "**/*.md",
        "**/*.ts",
      ],
    });
  `;
  const violations = checkOxfmtConfigSource("oxfmt.config.ts", source);
  assert.equal(violations.length, 5);
  assert.ok(violations.some((msg) => msg.includes("sortImports")));
  assert.ok(violations.some((msg) => msg.includes("sortTailwindcss")));
  assert.ok(violations.some((msg) => msg.includes("sortPackageJson")));
  assert.ok(violations.some((msg) => msg.includes("**/*.md")));
  assert.ok(violations.some((msg) => msg.includes("**/*.ts")));
});

test("accepts clean default oxfmt config with build-dir ignores", () => {
  const source = `
    export default defineConfig({
      ...ultracite,
      ignorePatterns: [
        ...ultracite.ignorePatterns,
        "**/.nitro",
        "**/artifacts",
        "**/screenshots",
      ],
      sortTailwindcss: {
        ...ultracite.sortTailwindcss,
        stylesheet: "./src/styles.css",
      },
    });
  `;
  assert.deepEqual(checkOxfmtConfigSource("oxfmt.config.ts", source), []);
});

test("flags inline oxlint, eslint, oxfmt, and prettier disable comments in code", () => {
  const jsSource = [
    "// oxlint-disable-next-line no-console",
    "console.log('a');",
    "/* eslint-disable no-unused-vars */",
    "// oxfmt-ignore",
    "/* prettier-ignore */",
    "const x = 1;",
  ].join("\n");
  const violations = checkInlineDisables("src/example.ts", jsSource);
  assert.equal(violations.length, 4);
});

test("ignores directive text inside string literals and regexes", () => {
  const jsSource = [
    'const pattern = "oxlint-disable-next-line";',
    "const re = /eslint-disable|oxfmt-ignore/u;",
    "export const msg = `prettier-ignore`;",
  ].join("\n");
  assert.deepEqual(checkInlineDisables("scripts/tool.mjs", jsSource), []);
});

test("flags inline ignore comments in CSS and Markdown files", () => {
  const cssSource = "/* oxfmt-ignore */\n.box { color: red; }\n";
  assert.equal(checkInlineDisables("src/styles.css", cssSource).length, 1);

  const mdSource = "<!-- prettier-ignore -->\n# Heading\n";
  assert.equal(checkInlineDisables("README.md", mdSource).length, 1);
});

test("checkRepoLintRules passes on a clean repo and skips generated files", () => {
  const dir = makeTempRepo();
  try {
    mkdirSync(path.join(dir, "src"), { recursive: true });
    writeFileSync(
      path.join(dir, "oxlint.config.ts"),
      "export default defineConfig({ extends: [core] });\n"
    );
    writeFileSync(
      path.join(dir, "oxfmt.config.ts"),
      "export default defineConfig({ ...ultracite });\n"
    );
    writeFileSync(
      path.join(dir, "src/routeTree.gen.ts"),
      "/* eslint-disable */\nexport const routeTree = {};\n"
    );
    writeFileSync(path.join(dir, "src/app.ts"), "export const ok = true;\n");

    const result = checkRepoLintRules(dir);
    assert.equal(result.ok, true);
    assert.deepEqual(result.violations, []);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("CLI exits non-zero when a repo contains a disabled rule or inline disable", () => {
  const dir = makeTempRepo();
  try {
    mkdirSync(path.join(dir, "src"), { recursive: true });
    writeFileSync(
      path.join(dir, "oxlint.config.ts"),
      'export default defineConfig({ rules: { "no-console": "off" } });\n'
    );
    writeFileSync(
      path.join(dir, "oxfmt.config.ts"),
      "export default defineConfig({ ...ultracite });\n"
    );
    writeFileSync(
      path.join(dir, "src/bad.ts"),
      "// oxlint-disable-next-line no-alert\nexport const x = 1;\n"
    );

    const run = spawnSync(
      process.execPath,
      [path.join(import.meta.dirname, "check-lint-rules.mjs"), dir],
      { encoding: "utf-8" }
    );
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /no-console/u);
    assert.match(run.stderr, /src\/bad\.ts/u);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("current repository passes checkRepoLintRules with zero violations", () => {
  const repoRoot = path.join(import.meta.dirname, "..");
  const result = checkRepoLintRules(repoRoot);
  assert.deepEqual(result.violations, []);
  assert.equal(result.ok, true);
});

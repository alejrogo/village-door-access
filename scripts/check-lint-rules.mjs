import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const INLINE_DISABLE_PATTERN =
  /\b(?:oxlint-disable(?:-(?:next-)?line)?|eslint-disable(?:-(?:next-)?line)?|oxfmt-ignore|prettier-ignore|biome-ignore)\b/u;

const DISABLED_OXFMT_FEATURES = new Set([
  "bracketSpacing",
  "semi",
  "sortImports",
  "sortPackageJson",
  "sortTailwindcss",
]);

const BLANKET_EXTENSION_IGNORE =
  /^\*{1,2}\/\*\.(?:[cm]?[jt]sx?|css|html|json|mdx?|ya?ml)$/u;

const IGNORED_DIRS = new Set([
  ".git",
  ".nitro",
  ".output",
  ".vercel",
  "artifacts",
  "coverage",
  "dist",
  "docs",
  "node_modules",
  "public",
  "screenshots",
]);

const GENERATED_FILE_PATTERN =
  /(?:^|\/)src\/generated\/|\.(?:gen|generated)\.[^/]+$/u;

const SCANNED_FILE_PATTERN = /\.(?:[cm]?[jt]sx?|css|html|mdx?)$/u;
const JS_TS_FILE_PATTERN = /\.(?:[cm]?[jt]sx?)$/u;
const NON_JS_COMMENT_PATTERN = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/gu;

const propertyNameText = (name) => {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
    return name.text;
  }
  return null;
};

const disabledSeverityLabel = (node) => {
  const target = ts.isArrayLiteralExpression(node) ? node.elements[0] : node;
  if (!target) {
    return null;
  }
  if (
    ts.isStringLiteral(target) &&
    (target.text === "off" || target.text === "warn")
  ) {
    return `"${target.text}"`;
  }
  if (
    ts.isNumericLiteral(target) &&
    (target.text === "0" || target.text === "1")
  ) {
    return target.text;
  }
  return null;
};

export const checkOxlintConfigSource = (filePath, source) => {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const violations = [];
  const inspectRulesObject = (obj) => {
    for (const prop of obj.properties) {
      if (!ts.isPropertyAssignment(prop)) {
        continue;
      }
      const ruleName = propertyNameText(prop.name);
      if (!ruleName) {
        continue;
      }
      const severity = disabledSeverityLabel(prop.initializer);
      if (severity) {
        violations.push(
          `${filePath}: oxlint rule "${ruleName}" is disabled or downgraded (${severity})`
        );
      }
    }
  };
  const visit = (node) => {
    if (
      ts.isPropertyAssignment(node) &&
      propertyNameText(node.name) === "rules" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      inspectRulesObject(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
};

export const checkOxfmtConfigSource = (filePath, source) => {
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const violations = [];
  const visit = (node) => {
    if (ts.isPropertyAssignment(node)) {
      const name = propertyNameText(node.name);
      if (
        name &&
        DISABLED_OXFMT_FEATURES.has(name) &&
        (node.initializer.kind === ts.SyntaxKind.FalseKeyword ||
          node.initializer.kind === ts.SyntaxKind.NullKeyword)
      ) {
        violations.push(
          `${filePath}: oxfmt option "${name}" must not be disabled`
        );
      }
      if (
        name === "ignorePatterns" &&
        ts.isArrayLiteralExpression(node.initializer)
      ) {
        for (const elem of node.initializer.elements) {
          if (
            ts.isStringLiteral(elem) &&
            BLANKET_EXTENSION_IGNORE.test(elem.text)
          ) {
            violations.push(
              `${filePath}: oxfmt ignorePatterns must not exclude "${elem.text}"`
            );
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
};

const lineNumberAt = (content, offset) =>
  content.slice(0, offset).split("\n").length;

const collectJsTsCommentRanges = (filePath, content) => {
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true
  );
  const seen = new Map();
  const addRanges = (ranges) => {
    if (!ranges) {
      return;
    }
    for (const range of ranges) {
      seen.set(range.pos, range);
    }
  };
  const visit = (node) => {
    addRanges(ts.getLeadingCommentRanges(content, node.getFullStart()));
    addRanges(ts.getTrailingCommentRanges(content, node.getEnd()));
    for (const child of node.getChildren(sourceFile)) {
      visit(child);
    }
  };
  visit(sourceFile);
  return [...seen.values()].toSorted((a, b) => a.pos - b.pos);
};

export const checkInlineDisables = (filePath, content) => {
  const violations = [];
  if (JS_TS_FILE_PATTERN.test(filePath)) {
    for (const range of collectJsTsCommentRanges(filePath, content)) {
      const comment = content.slice(range.pos, range.end);
      const match = INLINE_DISABLE_PATTERN.exec(comment);
      if (match) {
        const line = lineNumberAt(content, range.pos);
        violations.push(
          `${filePath}:${line}: inline disable comment "${match[0]}" is not allowed`
        );
      }
    }
    return violations;
  }
  for (const match of content.matchAll(NON_JS_COMMENT_PATTERN)) {
    const directive = INLINE_DISABLE_PATTERN.exec(match[0]);
    if (directive) {
      const line = lineNumberAt(content, match.index);
      violations.push(
        `${filePath}:${line}: inline disable comment "${directive[0]}" is not allowed`
      );
    }
  }
  return violations;
};

const walkFiles = (rootDir, currentDir = rootDir, results = []) => {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || relPath === "src/generated") {
        continue;
      }
      walkFiles(rootDir, fullPath, results);
      continue;
    }
    if (
      SCANNED_FILE_PATTERN.test(relPath) &&
      !GENERATED_FILE_PATTERN.test(relPath)
    ) {
      results.push(relPath);
    }
  }
  return results;
};

export const checkRepoLintRules = (rootDir) => {
  const violations = [];
  const oxlintPath = path.join(rootDir, "oxlint.config.ts");
  if (existsSync(oxlintPath)) {
    violations.push(
      ...checkOxlintConfigSource(
        "oxlint.config.ts",
        readFileSync(oxlintPath, "utf-8")
      )
    );
  }
  const oxfmtPath = path.join(rootDir, "oxfmt.config.ts");
  if (existsSync(oxfmtPath)) {
    violations.push(
      ...checkOxfmtConfigSource(
        "oxfmt.config.ts",
        readFileSync(oxfmtPath, "utf-8")
      )
    );
  }
  for (const relPath of walkFiles(rootDir)) {
    const content = readFileSync(path.join(rootDir, relPath), "utf-8");
    violations.push(...checkInlineDisables(relPath, content));
  }
  return { ok: violations.length === 0, violations };
};

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const targetDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(import.meta.dirname, "..");
  const result = checkRepoLintRules(targetDir);
  if (!result.ok) {
    for (const violation of result.violations) {
      console.error(violation);
    }
    process.exitCode = 1;
  }
}

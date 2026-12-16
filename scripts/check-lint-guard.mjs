/// <reference types="node" />
/// <reference lib="es2023" />
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

/**
 * @typedef {{ file: string; line: number; message: string }} LintGuardViolation
 * @typedef {{ env: ScopeBindings; expr: ts.Expression }} BoundVar
 * @typedef {{ env: ScopeBindings; fn: ts.FunctionLikeDeclaration }} BoundFn
 * @typedef {{ fns: Map<string, BoundFn>; vars: Map<string, BoundVar> }} ScopeBindings
 * @typedef {{ bindings: ScopeBindings; expr: ts.Expression }} ResolvedExpression
 * @typedef {{ baseName: string; ext: string; fullPath: string; relPath: string }} WalkedFile
 */

const SKIP_DIRS = new Set([
  ".git",
  ".next",
  ".next-docs",
  ".nitro",
  ".output",
  ".pnpm-store",
  ".scratch",
  ".turbo",
  ".vercel",
  ".verify",
  "artifacts",
  "build",
  "coverage",
  "dist",
  "dist-test",
  "node_modules",
  "out",
  "playwright-report",
  "screenshots",
  "test-results",
  "tmp",
]);

const SKIP_INLINE_BASENAMES = new Set([
  "package-lock.json",
  "payload-types.ts",
  "pnpm-lock.yaml",
  "routeTree.gen.ts",
]);

const SKIP_INLINE_PATH_PATTERNS = [
  /(?:^|\/)migrations\//u,
  /(?:^|\/)app\/\(payload\)\//u,
  /(?:^|\/)generated\//u,
  /(?:^|\/)public\/ie-incompatible\.html$/u,
  /(?:^|\/)chrome\/tech-db\.js$/u,
];

const OXLINT_BASELINE_RE =
  /^(?:oxlint\.baseline(?:\..+)?|oxlint-suppressions\.json)$/u;
const OXLINT_CONFIG_RE =
  /^(?:oxlint(?:\.[^/]+)?\.config\.(?:ts|mts|cts|js|mjs|cjs)|\.oxlintrc\.jsonc?)$/u;
const OXFMT_CONFIG_RE =
  /^(?:oxfmt(?:\.[^/]+)?\.config\.(?:ts|mts|cts|js|mjs|cjs)|\.oxfmtrc\.jsonc?)$/u;

const DISALLOWED_OXLINT_STRINGS = new Set(["allow", "off", "warn"]);
const DISALLOWED_OXLINT_NUMBERS = new Set([0, 1]);

const OXFMT_PROTECTED_KEYS = new Set([
  "bracketSpacing",
  "embeddedLanguageFormatting",
  "experimentalSortImports",
  "experimentalSortPackageJson",
  "experimentalSortTailwindcss",
  "experimentalTailwindcss",
  "insertFinalNewline",
  "jsdoc",
  "semi",
  "sortImports",
  "sortPackageJson",
  "sortTailwindcss",
]);

const OXFMT_CATCH_ALL_IGNORES = new Set([
  "*",
  "**",
  "**/*",
  ".",
  "app/**",
  "app/**/*",
  "src/**",
  "src/**/*",
]);

const JS_TS_EXTENSIONS = new Set([
  ".cjs",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".ts",
  ".tsx",
]);
const CSS_EXTENSIONS = new Set([".css", ".scss"]);
const MARKUP_EXTENSIONS = new Set([".html", ".md", ".mdx"]);

const QUICK_DIRECTIVE_RE =
  /(?:(?:oxlint|eslint)-disable|(?:oxfmt|prettier|biome)-ignore|\/\*[\s*]*(?:oxlint|eslint)\s)/iu;
const INLINE_DISABLE_DIRECTIVE_RE =
  /^\s*(?<directive>(?:oxlint|eslint)-disable(?:-(?:next-)?line|-file)?|(?:oxfmt|prettier)-ignore(?:-(?:start|end|attribute|file))?|biome-ignore(?:-(?:all|start|end))?)(?=$|[\s:,*])/iu;
const INLINE_RULE_CONFIG_RE =
  /^\s*(?<tool>oxlint|eslint)\s+["']?[a-z0-9@/_-]+["']?\s*:\s*(?:["']?(?:off|warn|error|allow|deny)\b|[012]\b|\[)/u;

const FENCE_RE = /^\s{0,3}(?<fence>`{3,}|~{3,})/u;
const HTML_COMMENT_RE = /<!--(?<body>[\s\S]*?)-->/gu;
const MDX_JSX_COMMENT_RE = /\{\s*\/\*(?<body>[\s\S]*?)\*\/\s*\}/gu;
const SCRIPT_BLOCK_RE = /<script\b[^>]*>(?<body>[\s\S]*?)<\/script\s*>/giu;
const STYLE_BLOCK_RE = /<style\b[^>]*>(?<body>[\s\S]*?)<\/style\s*>/giu;

const textHelpers = {
  /**
   * @param {string} left - Left string.
   * @param {string} right - Right string.
   * @returns {number} Code-unit comparison result.
   */
  compareAscii: (left, right) => {
    if (left < right) {
      return -1;
    }
    if (left > right) {
      return 1;
    }
    return 0;
  },

  /**
   * @param {LintGuardViolation} left - Left violation.
   * @param {LintGuardViolation} right - Right violation.
   * @returns {number} Deterministic sort order.
   */
  compareViolations: (left, right) => {
    const fileOrder = textHelpers.compareAscii(left.file, right.file);
    if (fileOrder !== 0) {
      return fileOrder;
    }
    if (left.line !== right.line) {
      return left.line - right.line;
    }
    return textHelpers.compareAscii(left.message, right.message);
  },

  /**
   * @param {string} source - Full file contents.
   * @param {number} offset - Character offset.
   * @returns {number} 1-based line number.
   */
  lineNumberForOffset: (source, offset) => {
    let line = 1;
    for (let i = 0; i < offset; i += 1) {
      if (source.codePointAt(i) === 10) {
        line += 1;
      }
    }
    return line;
  },

  /**
   * @param {ts.SourceFile} sourceFile - Parsed TypeScript source file.
   * @param {ts.Node} node - AST node.
   * @returns {number} 1-based line number.
   */
  lineNumberAt: (sourceFile, node) =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line +
    1,

  /**
   * @param {string} ext - Lowercase file extension.
   * @returns {ts.ScriptKind} Matching TypeScript script kind.
   */
  scriptKindFor: (ext) => {
    if (ext === ".tsx") {
      return ts.ScriptKind.TSX;
    }
    if (ext === ".jsx") {
      return ts.ScriptKind.JSX;
    }
    if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
      return ts.ScriptKind.JS;
    }
    return ts.ScriptKind.TS;
  },

  /**
   * @param {string} relativeFile - Repo-relative config path.
   * @param {string} content - Config file contents.
   * @returns {ts.SourceFile} Parsed config AST.
   */
  parseConfigSource: (relativeFile, content) => {
    const isJson =
      relativeFile.endsWith(".json") || relativeFile.endsWith(".jsonc");
    const ext = path.extname(relativeFile).toLowerCase();
    return ts.createSourceFile(
      relativeFile,
      isJson ? `(${content})` : content,
      ts.ScriptTarget.Latest,
      true,
      isJson ? ts.ScriptKind.TS : textHelpers.scriptKindFor(ext)
    );
  },

  /**
   * @param {string} pattern - Raw ignore pattern string.
   * @returns {string} Normalized ignore pattern.
   */
  normalizeIgnorePattern: (pattern) => {
    let normalized = pattern.trim();
    while (normalized.startsWith("./")) {
      normalized = normalized.slice(2);
    }
    if (normalized.length > 1 && normalized.endsWith("/")) {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  },
};

const astHelpers = {
  /**
   * @param {ts.Expression} node - Input expression.
   * @returns {ts.Expression} Unwrapped inner expression.
   */
  unwrapExpression: (node) => {
    let current = node;
    while (
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current)
    ) {
      current = current.expression;
    }
    return current;
  },

  /**
   * @param {ts.Node} node - Candidate AST node.
   * @returns {node is ts.FunctionLikeDeclaration} True when node introduces a nested function scope.
   */
  isFunctionScope: (node) =>
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node),

  /**
   * @param {ts.Node} scopeRoot - SourceFile or function body block.
   * @param {ScopeBindings} [parentBindings] - Enclosing lexical bindings.
   * @returns {ScopeBindings} Collected lexical variable and function bindings.
   */
  collectScopeBindings: (scopeRoot, parentBindings) => {
    /** @type {ScopeBindings} */
    const env = {
      fns: new Map(parentBindings?.fns),
      vars: new Map(parentBindings?.vars),
    };

    const walker = {
      /**
       * @param {ts.Node} node - Current AST node.
       * @returns {void} Visits lexical scope without entering nested functions.
       */
      visit: (node) => {
        if (node !== scopeRoot && astHelpers.isFunctionScope(node)) {
          if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
            env.fns.set(node.name.text, { env, fn: node });
            env.vars.delete(node.name.text);
          }
          return;
        }

        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer !== undefined
        ) {
          env.vars.set(node.name.text, { env, expr: node.initializer });
          const unwrapped = astHelpers.unwrapExpression(node.initializer);
          if (
            ts.isArrowFunction(unwrapped) ||
            ts.isFunctionExpression(unwrapped)
          ) {
            env.fns.set(node.name.text, { env, fn: unwrapped });
          } else {
            env.fns.delete(node.name.text);
          }
        }
        ts.forEachChild(node, walker.visit);
      },
    };

    walker.visit(scopeRoot);
    return env;
  },

  /**
   * @param {ts.FunctionLikeDeclaration} fnNode - Function or arrow node.
   * @param {ScopeBindings} env - Environment active at function entry.
   * @returns {ScopeBindings} Lexical environment for the function body.
   */
  createFunctionBodyBindings: (fnNode, env) =>
    fnNode.body !== undefined && ts.isBlock(fnNode.body)
      ? astHelpers.collectScopeBindings(fnNode.body, env)
      : env,

  /**
   * @param {ts.FunctionLikeDeclaration} fnNode - Function or arrow node.
   * @param {ScopeBindings} parentBindings - Enclosing lexical bindings.
   * @returns {ScopeBindings} Lexical bindings inside fnNode with params shadowing outer names.
   */
  createLexicalFunctionBindings: (fnNode, parentBindings) => {
    /** @type {ScopeBindings} */
    const paramCleared = {
      fns: new Map(parentBindings.fns),
      vars: new Map(parentBindings.vars),
    };
    for (const param of fnNode.parameters) {
      if (ts.isIdentifier(param.name)) {
        paramCleared.vars.delete(param.name.text);
        paramCleared.fns.delete(param.name.text);
      }
    }
    return astHelpers.createFunctionBodyBindings(fnNode, paramCleared);
  },

  /**
   * @param {ts.FunctionLikeDeclaration} fnNode - Function or arrow node.
   * @returns {ts.Expression[]} Returned expressions from function body.
   */
  collectFunctionReturns: (fnNode) => {
    if (fnNode.body === undefined) {
      return [];
    }
    if (!ts.isBlock(fnNode.body)) {
      return [fnNode.body];
    }
    /** @type {ts.Expression[]} */
    const returns = [];

    const walker = {
      /**
       * @param {ts.Node} node - Current body node.
       * @returns {void} Collects direct return statements.
       */
      visit: (node) => {
        if (node !== fnNode && astHelpers.isFunctionScope(node)) {
          return;
        }
        if (ts.isReturnStatement(node) && node.expression !== undefined) {
          returns.push(node.expression);
        }
        ts.forEachChild(node, walker.visit);
      },
    };

    walker.visit(fnNode.body);
    return returns;
  },

  /**
   * @param {BoundFn} fnEntry - Target function and its lexical defining scope.
   * @param {ts.NodeArray<ts.Expression>} args - Call arguments.
   * @param {ScopeBindings} callerBindings - Caller scope bindings.
   * @returns {ScopeBindings} Lexical bindings overlaid with call arguments.
   */
  withCallParamBindings: (fnEntry, args, callerBindings) => {
    if (fnEntry.fn.parameters.length === 0) {
      return fnEntry.env;
    }
    const nextVars = new Map(fnEntry.env.vars);
    const nextFns = new Map(fnEntry.env.fns);
    for (let i = 0; i < fnEntry.fn.parameters.length; i += 1) {
      const param = fnEntry.fn.parameters[i];
      if (param === undefined || !ts.isIdentifier(param.name)) {
        continue;
      }
      const paramName = param.name.text;
      const arg = args[i];
      /** @type {BoundVar | undefined} */
      let bound;
      if (arg !== undefined) {
        bound = { env: callerBindings, expr: arg };
      } else if (param.initializer !== undefined) {
        bound = { env: fnEntry.env, expr: param.initializer };
      }
      if (bound === undefined) {
        nextVars.delete(paramName);
        nextFns.delete(paramName);
        continue;
      }
      nextVars.set(paramName, bound);
      const unwrapped = astHelpers.unwrapExpression(bound.expr);
      if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
        nextFns.set(paramName, { env: bound.env, fn: unwrapped });
      } else if (ts.isIdentifier(unwrapped)) {
        const passedFn = bound.env.fns.get(unwrapped.text);
        if (passedFn === undefined) {
          nextFns.delete(paramName);
        } else {
          nextFns.set(paramName, passedFn);
        }
      } else {
        nextFns.delete(paramName);
      }
    }
    return { fns: nextFns, vars: nextVars };
  },

  /**
   * @param {ts.CallExpression} expr - Call expression.
   * @returns {boolean} True when calling defineConfig.
   */
  isDefineConfigCall: (expr) => {
    const callee = astHelpers.unwrapExpression(expr.expression);
    if (ts.isIdentifier(callee)) {
      return callee.text === "defineConfig";
    }
    if (ts.isPropertyAccessExpression(callee)) {
      return callee.name.text === "defineConfig";
    }
    return false;
  },

  /**
   * @param {ts.CallExpression} expr - Call expression.
   * @returns {boolean} True when calling Object.assign.
   */
  isObjectAssignCall: (expr) => {
    const callee = astHelpers.unwrapExpression(expr.expression);
    return (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "Object" &&
      callee.name.text === "assign"
    );
  },

  /**
   * @param {ts.CallExpression} expr - Call expression.
   * @returns {boolean} True when calling Object.fromEntries.
   */
  isObjectFromEntriesCall: (expr) => {
    const callee = astHelpers.unwrapExpression(expr.expression);
    return (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === "Object" &&
      callee.name.text === "fromEntries"
    );
  },

  /**
   * @param {ts.CallExpression} callExpr - Call expression to resolve.
   * @param {ScopeBindings} bindings - Caller scope bindings.
   * @param {ReadonlySet<ts.Node>} seenNodes - Visited AST nodes for cycle detection.
   * @returns {ResolvedExpression[]} Resolved candidate expressions.
   */
  resolveCallExpression: (callExpr, bindings, seenNodes) => {
    const [firstArg] = callExpr.arguments;
    if (astHelpers.isDefineConfigCall(callExpr) && firstArg !== undefined) {
      return astHelpers.resolveExpressions(firstArg, bindings, seenNodes);
    }
    if (astHelpers.isObjectAssignCall(callExpr)) {
      return callExpr.arguments.flatMap((arg) =>
        astHelpers.resolveExpressions(arg, bindings, seenNodes)
      );
    }
    const callee = astHelpers.unwrapExpression(callExpr.expression);
    if (ts.isIdentifier(callee)) {
      const fnEntry = bindings.fns.get(callee.text);
      if (fnEntry !== undefined && !seenNodes.has(fnEntry.fn)) {
        const nextSeen = new Set([...seenNodes, fnEntry.fn]);
        const paramEnv = astHelpers.withCallParamBindings(
          fnEntry,
          callExpr.arguments,
          bindings
        );
        const bodyEnv = astHelpers.createFunctionBodyBindings(
          fnEntry.fn,
          paramEnv
        );
        return astHelpers
          .collectFunctionReturns(fnEntry.fn)
          .flatMap((ret) =>
            astHelpers.resolveExpressions(ret, bodyEnv, nextSeen)
          );
      }
    }
    return [{ bindings, expr: callExpr }];
  },

  /**
   * @param {ts.Expression} expr - Expression to resolve.
   * @param {ScopeBindings} bindings - Current scope bindings.
   * @param {ReadonlySet<ts.Node>} seenNodes - Visited AST nodes for cycle detection.
   * @returns {ResolvedExpression[]} Resolved candidate expressions.
   */
  resolveExpressions: (expr, bindings, seenNodes = new Set()) => {
    const unwrapped = astHelpers.unwrapExpression(expr);

    if (ts.isIdentifier(unwrapped)) {
      const bound = bindings.vars.get(unwrapped.text);
      if (bound === undefined || seenNodes.has(bound.expr)) {
        return [{ bindings, expr: unwrapped }];
      }
      const nextSeen = new Set([...seenNodes, bound.expr]);
      return astHelpers.resolveExpressions(bound.expr, bound.env, nextSeen);
    }

    if (ts.isConditionalExpression(unwrapped)) {
      return [
        ...astHelpers.resolveExpressions(
          unwrapped.whenTrue,
          bindings,
          seenNodes
        ),
        ...astHelpers.resolveExpressions(
          unwrapped.whenFalse,
          bindings,
          seenNodes
        ),
      ];
    }

    if (
      ts.isBinaryExpression(unwrapped) &&
      (unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        unwrapped.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      return [
        ...astHelpers.resolveExpressions(unwrapped.left, bindings, seenNodes),
        ...astHelpers.resolveExpressions(unwrapped.right, bindings, seenNodes),
      ];
    }

    if (ts.isCallExpression(unwrapped)) {
      return astHelpers.resolveCallExpression(unwrapped, bindings, seenNodes);
    }

    return [{ bindings, expr: unwrapped }];
  },

  /**
   * @param {ts.Expression} node - Candidate string literal node.
   * @returns {string | undefined} Literal string value if static.
   */
  readStringLiteral: (node) =>
    ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
      ? node.text
      : undefined,

  /**
   * @param {ts.PropertyName} name - Property name AST node.
   * @param {ScopeBindings} bindings - Scope bindings for computed keys.
   * @returns {string | undefined} Resolved static property name.
   */
  readPropertyName: (name, bindings) => {
    /** @type {string | undefined} */
    let result;
    if (
      ts.isIdentifier(name) ||
      ts.isStringLiteral(name) ||
      ts.isNumericLiteral(name)
    ) {
      result = name.text;
    } else if (ts.isComputedPropertyName(name)) {
      const resolved = astHelpers.resolveExpressions(name.expression, bindings);
      for (const item of resolved) {
        const text = astHelpers.readStringLiteral(item.expr);
        if (text !== undefined) {
          result = text;
          break;
        }
      }
    }
    return result;
  },

  /**
   * @param {ts.ObjectLiteralElementLike} prop - Object literal property.
   * @param {ScopeBindings} bindings - Scope bindings.
   * @returns {{ name: string; value: ts.Expression } | undefined} Resolved key/value pair.
   */
  readPropEntry: (prop, bindings) => {
    /** @type {{ name: string; value: ts.Expression } | undefined} */
    let result;
    if (ts.isShorthandPropertyAssignment(prop)) {
      result = { name: prop.name.text, value: prop.name };
    } else if (ts.isPropertyAssignment(prop)) {
      const name = astHelpers.readPropertyName(prop.name, bindings);
      if (name !== undefined) {
        result = { name, value: prop.initializer };
      }
    }
    return result;
  },

  /**
   * @param {ts.SourceFile} sourceFile - Parsed config file.
   * @param {boolean} isJson - Whether source was wrapped JSON/JSONC.
   * @returns {ts.Expression[]} Root exported configuration expressions.
   */
  findRootConfigExpressions: (sourceFile, isJson) => {
    /** @type {ts.Expression[]} */
    const roots = [];
    for (const stmt of sourceFile.statements) {
      if (ts.isExportAssignment(stmt) && stmt.isExportEquals !== true) {
        roots.push(stmt.expression);
      } else if (ts.isExpressionStatement(stmt)) {
        if (isJson) {
          roots.push(stmt.expression);
        } else if (
          ts.isBinaryExpression(stmt.expression) &&
          stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isPropertyAccessExpression(stmt.expression.left) &&
          ts.isIdentifier(stmt.expression.left.expression) &&
          stmt.expression.left.expression.text === "module" &&
          stmt.expression.left.name.text === "exports"
        ) {
          roots.push(stmt.expression.right);
        }
      }
    }
    return roots;
  },
};

const oxlintGuard = {
  /**
   * @param {ts.Expression} expr - Rule severity expression.
   * @param {ScopeBindings} bindings - Scope bindings.
   * @returns {string[]} Disallowed severity representations.
   */
  findDisallowedSeverities: (expr, bindings) => {
    /** @type {string[]} */
    const results = [];
    for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
      let candidates = [resolved];
      if (ts.isArrayLiteralExpression(resolved.expr)) {
        const [firstElement] = resolved.expr.elements;
        if (firstElement !== undefined) {
          candidates = astHelpers.resolveExpressions(
            firstElement,
            resolved.bindings
          );
        }
      }

      for (const candidate of candidates) {
        const text = astHelpers.readStringLiteral(candidate.expr);
        if (text !== undefined && DISALLOWED_OXLINT_STRINGS.has(text)) {
          results.push(JSON.stringify(text));
          continue;
        }
        if (ts.isNumericLiteral(candidate.expr)) {
          const numeric = Number(candidate.expr.text);
          if (DISALLOWED_OXLINT_NUMBERS.has(numeric)) {
            results.push(String(numeric));
          }
        }
      }
    }
    return results;
  },

  /**
   * @param {string} relativeFile - Repo-relative config path.
   * @param {string} content - Config file source.
   * @returns {LintGuardViolation[]} Violations found in oxlint config.
   */
  inspect: (relativeFile, content) => {
    const isJson =
      relativeFile.endsWith(".json") || relativeFile.endsWith(".jsonc");
    const sourceFile = textHelpers.parseConfigSource(relativeFile, content);
    const rootBindings = astHelpers.collectScopeBindings(sourceFile);
    /** @type {LintGuardViolation[]} */
    const violations = [];
    /** @type {Set<string>} */
    const seenKeys = new Set();

    const checker = {
      /**
       * @param {ts.Node} node - Offending AST node.
       * @param {string} message - Violation description.
       * @returns {void} Records a deduplicated violation.
       */
      addViolation: (node, message) => {
        const line = textHelpers.lineNumberAt(sourceFile, node);
        const dedupeKey = `${String(line)}:${message}`;
        if (seenKeys.has(dedupeKey)) {
          return;
        }
        seenKeys.add(dedupeKey);
        violations.push({ file: relativeFile, line, message });
      },

      /**
       * @param {ts.Node} node - Property or pair node.
       * @param {string} ruleName - Rule or category key.
       * @param {ts.Expression} valueExpr - Assigned severity expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @returns {void} Checks severity and recommended flag.
       */
      checkRuleEntry: (node, ruleName, valueExpr, bindings) => {
        if (ruleName === "recommended") {
          for (const resolved of astHelpers.resolveExpressions(
            valueExpr,
            bindings
          )) {
            if (resolved.expr.kind === ts.SyntaxKind.FalseKeyword) {
              checker.addViolation(
                node,
                'Oxlint option "recommended" cannot be set to false'
              );
            }
          }
        }
        for (const severity of oxlintGuard.findDisallowedSeverities(
          valueExpr,
          bindings
        )) {
          checker.addViolation(
            node,
            `Oxlint rule "${ruleName}" is set to disallowed severity ${severity}`
          );
        }
      },

      /**
       * @param {ts.ArrayLiteralExpression} pairNode - Two-element [key, value] literal.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {string} fallbackName - Fallback rule name when key is dynamic.
       * @returns {void} Checks a single Object.fromEntries pair.
       */
      inspectFromEntriesPair: (pairNode, bindings, fallbackName) => {
        const [keyNode, valNode] = pairNode.elements;
        if (valNode === undefined) {
          return;
        }
        let ruleName = fallbackName;
        if (keyNode !== undefined) {
          for (const item of astHelpers.resolveExpressions(keyNode, bindings)) {
            const staticKey = astHelpers.readStringLiteral(item.expr);
            if (staticKey !== undefined) {
              ruleName = staticKey;
              break;
            }
          }
        }
        checker.checkRuleEntry(pairNode, ruleName, valNode, bindings);
      },

      /**
       * @param {ts.CallExpression} callExpr - Array.prototype.map call expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @returns {void} Checks mapped pairs passed to Object.fromEntries.
       */
      inspectFromEntriesMap: (callExpr, bindings) => {
        const [mapCallback] = callExpr.arguments;
        if (mapCallback === undefined) {
          return;
        }
        const cb = astHelpers.unwrapExpression(mapCallback);
        if (!(ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) {
          return;
        }
        const cbBindings = astHelpers.createLexicalFunctionBindings(
          cb,
          bindings
        );
        for (const ret of astHelpers.collectFunctionReturns(cb)) {
          for (const pairItem of astHelpers.resolveExpressions(
            ret,
            cbBindings
          )) {
            if (ts.isArrayLiteralExpression(pairItem.expr)) {
              checker.inspectFromEntriesPair(
                pairItem.expr,
                pairItem.bindings,
                "<mapped>"
              );
            }
          }
        }
      },

      /**
       * @param {ts.Expression} argExpr - Argument to Object.fromEntries.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @returns {void} Checks entry pairs for disallowed severities.
       */
      inspectFromEntriesArg: (argExpr, bindings) => {
        for (const resolved of astHelpers.resolveExpressions(
          argExpr,
          bindings
        )) {
          if (ts.isArrayLiteralExpression(resolved.expr)) {
            for (const el of resolved.expr.elements) {
              if (ts.isSpreadElement(el)) {
                checker.inspectFromEntriesArg(el.expression, resolved.bindings);
                continue;
              }
              for (const pairItem of astHelpers.resolveExpressions(
                el,
                resolved.bindings
              )) {
                if (ts.isArrayLiteralExpression(pairItem.expr)) {
                  checker.inspectFromEntriesPair(
                    pairItem.expr,
                    pairItem.bindings,
                    "<computed>"
                  );
                }
              }
            }
            continue;
          }

          if (
            ts.isCallExpression(resolved.expr) &&
            ts.isPropertyAccessExpression(resolved.expr.expression) &&
            resolved.expr.expression.name.text === "map"
          ) {
            checker.inspectFromEntriesMap(resolved.expr, resolved.bindings);
          }
        }
      },

      /**
       * @param {ts.Expression} expr - Target rules or categories expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ObjectLiteralExpression>} visitedObjects - Cycle guard.
       * @returns {void} Inspects resolved rule maps.
       */
      inspectRuleTarget: (expr, bindings, visitedObjects) => {
        for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
          if (ts.isObjectLiteralExpression(resolved.expr)) {
            checker.inspectRuleMap(
              resolved.expr,
              resolved.bindings,
              visitedObjects
            );
          } else if (
            ts.isCallExpression(resolved.expr) &&
            astHelpers.isObjectFromEntriesCall(resolved.expr)
          ) {
            const [firstArg] = resolved.expr.arguments;
            if (firstArg !== undefined) {
              checker.inspectFromEntriesArg(firstArg, resolved.bindings);
            }
          }
        }
      },

      /**
       * @param {ts.ObjectLiteralExpression} obj - Rule map object literal.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ObjectLiteralExpression>} visitedObjects - Cycle guard.
       * @returns {void} Inspects each rule entry in map.
       */
      inspectRuleMap: (obj, bindings, visitedObjects) => {
        if (visitedObjects.has(obj)) {
          return;
        }
        visitedObjects.add(obj);

        for (const prop of obj.properties) {
          if (ts.isSpreadAssignment(prop)) {
            checker.inspectRuleTarget(
              prop.expression,
              bindings,
              visitedObjects
            );
            continue;
          }
          const entry = astHelpers.readPropEntry(prop, bindings);
          if (entry !== undefined) {
            checker.checkRuleEntry(prop, entry.name, entry.value, bindings);
          }
        }
      },

      /**
       * @param {ts.ObjectLiteralExpression} obj - Config or override object.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ObjectLiteralExpression>} visitedConfigs - Cycle guard.
       * @returns {void} Inspects config sections recursively.
       */
      inspectConfigObject: (obj, bindings, visitedConfigs) => {
        if (visitedConfigs.has(obj)) {
          return;
        }
        visitedConfigs.add(obj);

        for (const prop of obj.properties) {
          if (ts.isSpreadAssignment(prop)) {
            for (const spread of astHelpers.resolveExpressions(
              prop.expression,
              bindings
            )) {
              if (ts.isObjectLiteralExpression(spread.expr)) {
                checker.inspectConfigObject(
                  spread.expr,
                  spread.bindings,
                  visitedConfigs
                );
              }
            }
            continue;
          }

          const entry = astHelpers.readPropEntry(prop, bindings);
          if (entry === undefined) {
            continue;
          }

          if (entry.name === "recommended") {
            for (const resolved of astHelpers.resolveExpressions(
              entry.value,
              bindings
            )) {
              if (resolved.expr.kind === ts.SyntaxKind.FalseKeyword) {
                checker.addViolation(
                  prop,
                  'Oxlint option "recommended" cannot be set to false'
                );
              }
            }
          } else if (entry.name === "rules" || entry.name === "categories") {
            checker.inspectRuleTarget(entry.value, bindings, new Set());
          } else if (entry.name === "overrides" || entry.name === "extends") {
            checker.inspectConfigCollection(
              entry.value,
              bindings,
              visitedConfigs
            );
          }
        }
      },

      /**
       * @param {ts.Expression} expr - Override/extends array or object expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ObjectLiteralExpression>} visitedConfigs - Cycle guard.
       * @returns {void} Inspects nested override configs.
       */
      inspectConfigCollection: (expr, bindings, visitedConfigs) => {
        for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
          if (ts.isObjectLiteralExpression(resolved.expr)) {
            checker.inspectConfigObject(
              resolved.expr,
              resolved.bindings,
              visitedConfigs
            );
          } else if (ts.isArrayLiteralExpression(resolved.expr)) {
            for (const el of resolved.expr.elements) {
              const target = ts.isSpreadElement(el) ? el.expression : el;
              checker.inspectConfigCollection(
                target,
                resolved.bindings,
                visitedConfigs
              );
            }
          } else if (
            ts.isCallExpression(resolved.expr) &&
            ts.isPropertyAccessExpression(resolved.expr.expression) &&
            resolved.expr.expression.name.text === "map"
          ) {
            const [mapCallback] = resolved.expr.arguments;
            if (mapCallback !== undefined) {
              const cb = astHelpers.unwrapExpression(mapCallback);
              if (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) {
                const cbBindings = astHelpers.createLexicalFunctionBindings(
                  cb,
                  resolved.bindings
                );
                for (const ret of astHelpers.collectFunctionReturns(cb)) {
                  checker.inspectConfigCollection(
                    ret,
                    cbBindings,
                    visitedConfigs
                  );
                }
              }
            }
          }
        }
      },

      /**
       * @param {ts.Node} node - Current AST node.
       * @param {ScopeBindings} bindings - Lexical bindings at node.
       * @returns {void} Visits AST for rules, categories, overrides, extends, and recommended.
       */
      visit: (node, bindings) => {
        if (astHelpers.isFunctionScope(node)) {
          for (const param of node.parameters) {
            if (param.initializer !== undefined) {
              checker.visit(param.initializer, bindings);
            }
          }
          if (node.body !== undefined) {
            checker.visit(
              node.body,
              astHelpers.createLexicalFunctionBindings(node, bindings)
            );
          }
          return;
        }
        if (
          ts.isPropertyAssignment(node) ||
          ts.isShorthandPropertyAssignment(node)
        ) {
          const entry = astHelpers.readPropEntry(node, bindings);
          if (entry !== undefined) {
            if (entry.name === "rules" || entry.name === "categories") {
              checker.inspectRuleTarget(entry.value, bindings, new Set());
            } else if (entry.name === "recommended") {
              for (const resolved of astHelpers.resolveExpressions(
                entry.value,
                bindings
              )) {
                if (resolved.expr.kind === ts.SyntaxKind.FalseKeyword) {
                  checker.addViolation(
                    node,
                    'Oxlint option "recommended" cannot be set to false'
                  );
                }
              }
            } else if (entry.name === "overrides" || entry.name === "extends") {
              checker.inspectConfigCollection(entry.value, bindings, new Set());
            }
          }
        }
        ts.forEachChild(node, (child) => {
          checker.visit(child, bindings);
        });
      },
    };

    for (const rootExpr of astHelpers.findRootConfigExpressions(
      sourceFile,
      isJson
    )) {
      checker.inspectConfigCollection(rootExpr, rootBindings, new Set());
    }

    checker.visit(sourceFile, rootBindings);
    return violations;
  },
};

const oxfmtGuard = {
  /**
   * @param {ts.Expression} expr - Option value expression.
   * @param {ScopeBindings} bindings - Scope bindings.
   * @returns {string[]} Disallowed option value labels.
   */
  findDisallowedValues: (expr, bindings) => {
    /** @type {string[]} */
    const results = [];
    for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
      if (resolved.expr.kind === ts.SyntaxKind.FalseKeyword) {
        results.push("false");
        continue;
      }
      const text = astHelpers.readStringLiteral(resolved.expr);
      if (text === "off") {
        results.push('"off"');
        continue;
      }
      if (
        ts.isNumericLiteral(resolved.expr) &&
        Number(resolved.expr.text) === 0
      ) {
        results.push("0");
      }
    }
    return results;
  },

  /**
   * @param {string} relativeFile - Repo-relative config path.
   * @param {string} content - Config file source.
   * @returns {LintGuardViolation[]} Violations found in oxfmt config.
   */
  inspect: (relativeFile, content) => {
    const isJson =
      relativeFile.endsWith(".json") || relativeFile.endsWith(".jsonc");
    const sourceFile = textHelpers.parseConfigSource(relativeFile, content);
    const rootBindings = astHelpers.collectScopeBindings(sourceFile);
    /** @type {LintGuardViolation[]} */
    const violations = [];
    /** @type {Set<string>} */
    const seenKeys = new Set();

    const checker = {
      /**
       * @param {ts.Node} node - Offending AST node.
       * @param {string} message - Violation description.
       * @returns {void} Records a deduplicated violation.
       */
      addViolation: (node, message) => {
        const line = textHelpers.lineNumberAt(sourceFile, node);
        const dedupeKey = `${String(line)}:${message}`;
        if (seenKeys.has(dedupeKey)) {
          return;
        }
        seenKeys.add(dedupeKey);
        violations.push({ file: relativeFile, line, message });
      },

      /**
       * @param {ts.Expression} expr - ignorePatterns array expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ArrayLiteralExpression>} visitedArrays - Cycle guard.
       * @returns {void} Flags catch-all ignore patterns.
       */
      inspectIgnorePatterns: (expr, bindings, visitedArrays) => {
        for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
          if (
            !ts.isArrayLiteralExpression(resolved.expr) ||
            visitedArrays.has(resolved.expr)
          ) {
            continue;
          }
          visitedArrays.add(resolved.expr);

          for (const el of resolved.expr.elements) {
            if (ts.isSpreadElement(el)) {
              checker.inspectIgnorePatterns(
                el.expression,
                resolved.bindings,
                visitedArrays
              );
              continue;
            }
            for (const item of astHelpers.resolveExpressions(
              el,
              resolved.bindings
            )) {
              const rawPattern = astHelpers.readStringLiteral(item.expr);
              if (
                rawPattern !== undefined &&
                OXFMT_CATCH_ALL_IGNORES.has(
                  textHelpers.normalizeIgnorePattern(rawPattern)
                )
              ) {
                checker.addViolation(
                  el,
                  `Oxfmt ignorePatterns cannot contain catch-all pattern ${JSON.stringify(rawPattern)}`
                );
              }
            }
          }
        }
      },

      /**
       * @param {ts.Expression} expr - Override entry or collection expression.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {Set<ts.ObjectLiteralExpression>} visitedObjects - Cycle guard.
       * @returns {void} Inspects overrides[*].options objects.
       */
      inspectOverrideEntry: (expr, bindings, visitedObjects) => {
        for (const resolved of astHelpers.resolveExpressions(expr, bindings)) {
          if (ts.isObjectLiteralExpression(resolved.expr)) {
            for (const prop of resolved.expr.properties) {
              if (ts.isSpreadAssignment(prop)) {
                checker.inspectOverrideEntry(
                  prop.expression,
                  resolved.bindings,
                  visitedObjects
                );
                continue;
              }
              const entry = astHelpers.readPropEntry(prop, resolved.bindings);
              if (entry?.name === "options") {
                for (const optObj of astHelpers.resolveExpressions(
                  entry.value,
                  resolved.bindings
                )) {
                  if (ts.isObjectLiteralExpression(optObj.expr)) {
                    checker.inspectOptionsObject(
                      optObj.expr,
                      optObj.bindings,
                      false,
                      visitedObjects
                    );
                  }
                }
              }
            }
          } else if (ts.isArrayLiteralExpression(resolved.expr)) {
            for (const el of resolved.expr.elements) {
              const target = ts.isSpreadElement(el) ? el.expression : el;
              checker.inspectOverrideEntry(
                target,
                resolved.bindings,
                visitedObjects
              );
            }
          } else if (
            ts.isCallExpression(resolved.expr) &&
            ts.isPropertyAccessExpression(resolved.expr.expression) &&
            resolved.expr.expression.name.text === "map"
          ) {
            const [mapCallback] = resolved.expr.arguments;
            if (mapCallback !== undefined) {
              const cb = astHelpers.unwrapExpression(mapCallback);
              if (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) {
                const cbBindings = astHelpers.createLexicalFunctionBindings(
                  cb,
                  resolved.bindings
                );
                for (const ret of astHelpers.collectFunctionReturns(cb)) {
                  checker.inspectOverrideEntry(ret, cbBindings, visitedObjects);
                }
              }
            }
          }
        }
      },

      /**
       * @param {ts.ObjectLiteralExpression} obj - Top-level or override options object.
       * @param {ScopeBindings} bindings - Scope bindings.
       * @param {boolean} isTopLevel - Whether inspecting root config object.
       * @param {Set<ts.ObjectLiteralExpression>} visitedObjects - Cycle guard.
       * @returns {void} Checks formatting options, ignores, and overrides.
       */
      inspectOptionsObject: (obj, bindings, isTopLevel, visitedObjects) => {
        if (visitedObjects.has(obj)) {
          return;
        }
        visitedObjects.add(obj);

        for (const prop of obj.properties) {
          if (ts.isSpreadAssignment(prop)) {
            for (const spread of astHelpers.resolveExpressions(
              prop.expression,
              bindings
            )) {
              if (ts.isObjectLiteralExpression(spread.expr)) {
                checker.inspectOptionsObject(
                  spread.expr,
                  spread.bindings,
                  isTopLevel,
                  visitedObjects
                );
              }
            }
            continue;
          }

          const entry = astHelpers.readPropEntry(prop, bindings);
          if (entry === undefined) {
            continue;
          }

          if (OXFMT_PROTECTED_KEYS.has(entry.name)) {
            for (const bad of oxfmtGuard.findDisallowedValues(
              entry.value,
              bindings
            )) {
              checker.addViolation(
                prop,
                `Oxfmt option "${entry.name}" cannot be set to ${bad}`
              );
            }
          }

          if (isTopLevel && entry.name === "ignorePatterns") {
            checker.inspectIgnorePatterns(entry.value, bindings, new Set());
          }

          if (isTopLevel && entry.name === "overrides") {
            checker.inspectOverrideEntry(entry.value, bindings, visitedObjects);
          }
        }
      },
    };

    for (const rootExpr of astHelpers.findRootConfigExpressions(
      sourceFile,
      isJson
    )) {
      for (const resolved of astHelpers.resolveExpressions(
        rootExpr,
        rootBindings
      )) {
        if (ts.isObjectLiteralExpression(resolved.expr)) {
          checker.inspectOptionsObject(
            resolved.expr,
            resolved.bindings,
            true,
            new Set()
          );
        }
      }
    }

    return violations;
  },
};

const commentGuard = {
  /**
   * @param {string} commentBody - Inner comment text without delimiters.
   * @param {number} startLine - 1-based start line of comment.
   * @param {string} relativeFile - Repo-relative file path.
   * @param {boolean} isBlock - True for JS/TS/MDX block comments.
   * @param {LintGuardViolation[]} violations - Mutable violations collector.
   * @returns {void} Appends any directive violations found in commentBody.
   */
  pushCommentViolations: (
    commentBody,
    startLine,
    relativeFile,
    isBlock,
    violations
  ) => {
    const lines = commentBody.split("\n");
    let flaggedLine = false;

    for (let offset = 0; offset < lines.length; offset += 1) {
      const lineText = lines[offset] ?? "";
      const cleaned = lineText.replace(/^\s*\*+\s*/u, "");
      const match = INLINE_DISABLE_DIRECTIVE_RE.exec(cleaned);
      if (match?.groups?.directive !== undefined) {
        flaggedLine = true;
        violations.push({
          file: relativeFile,
          line: startLine + offset,
          message: `Inline lint/format disable directive "${match.groups.directive}" is not allowed`,
        });
      }
    }

    if (isBlock && !flaggedLine) {
      const configMatch = INLINE_RULE_CONFIG_RE.exec(commentBody);
      if (configMatch?.groups?.tool !== undefined) {
        violations.push({
          file: relativeFile,
          line: startLine,
          message: `Inline ${configMatch.groups.tool} rule configuration comment is not allowed`,
        });
      }
    }
  },

  /**
   * @param {ts.SourceFile} sourceFile - Parsed JS/TS/JSX/TSX source file.
   * @param {string} source - Original source text.
   * @returns {ts.CommentRange[]} Sorted comment ranges outside non-code spans.
   */
  collectAstCommentRanges: (sourceFile, source) => {
    /** @type {Set<number>} */
    const seen = new Set();
    /** @type {ts.CommentRange[]} */
    const ranges = [];
    /** @type {[number, number][]} */
    const nonCodeSpans = [];

    const walker = {
      /**
       * @param {readonly ts.CommentRange[] | undefined} found - Comment ranges.
       * @returns {void} Records unseen comment ranges.
       */
      addRanges: (found) => {
        if (found === undefined) {
          return;
        }
        for (const range of found) {
          if (!seen.has(range.pos)) {
            seen.add(range.pos);
            ranges.push(range);
          }
        }
      },

      /**
       * @param {ts.Node} node - AST node.
       * @returns {void} Records string, regex, template, and JSX text spans.
       */
      recordNonCodeSpan: (node) => {
        if (node.kind === ts.SyntaxKind.JsxText) {
          nonCodeSpans.push([node.getFullStart(), node.getEnd()]);
          return;
        }
        if (
          node.kind === ts.SyntaxKind.TemplateMiddle ||
          node.kind === ts.SyntaxKind.TemplateTail
        ) {
          nonCodeSpans.push([node.getStart(sourceFile) + 1, node.getEnd()]);
          return;
        }
        if (
          node.kind === ts.SyntaxKind.TemplateHead ||
          node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ||
          node.kind === ts.SyntaxKind.StringLiteral ||
          node.kind === ts.SyntaxKind.RegularExpressionLiteral
        ) {
          nonCodeSpans.push([node.getStart(sourceFile), node.getEnd()]);
        }
      },

      /**
       * @param {ts.Node} node - Current AST node.
       * @returns {void} Walks all tokens including JSX and template expressions.
       */
      visit: (node) => {
        walker.recordNonCodeSpan(node);
        if (node.kind !== ts.SyntaxKind.JsxText) {
          walker.addRanges(
            ts.getLeadingCommentRanges(source, node.getFullStart())
          );
          walker.addRanges(ts.getTrailingCommentRanges(source, node.getEnd()));
        }
        for (const child of node.getChildren(sourceFile)) {
          walker.visit(child);
        }
      },
    };

    walker.visit(sourceFile);

    return ranges
      .filter(
        (range) =>
          !nonCodeSpans.some(
            ([start, end]) => range.pos >= start && range.pos < end
          )
      )
      .toSorted((left, right) => left.pos - right.pos);
  },

  /**
   * @param {string} relativeFile - Repo-relative file path.
   * @param {string} source - JS/TS/JSX/TSX source text.
   * @param {string} ext - Lowercase extension.
   * @param {number} lineOffset - Starting line offset for embedded blocks.
   * @returns {LintGuardViolation[]} Comment directive violations.
   */
  inspectJsTs: (relativeFile, source, ext, lineOffset = 0) => {
    const sourceFile = ts.createSourceFile(
      relativeFile,
      source,
      ts.ScriptTarget.Latest,
      true,
      textHelpers.scriptKindFor(ext)
    );
    /** @type {LintGuardViolation[]} */
    const violations = [];

    for (const range of commentGuard.collectAstCommentRanges(
      sourceFile,
      source
    )) {
      const raw = source.slice(range.pos, range.end);
      const isBlock = range.kind === ts.SyntaxKind.MultiLineCommentTrivia;
      const body = isBlock ? raw.slice(2, -2) : raw.slice(2);
      const startLine =
        sourceFile.getLineAndCharacterOfPosition(range.pos).line +
        1 +
        lineOffset;
      commentGuard.pushCommentViolations(
        body,
        startLine,
        relativeFile,
        isBlock,
        violations
      );
    }

    return violations;
  },

  /**
   * @param {string} relativeFile - Repo-relative file path.
   * @param {string} source - CSS or SCSS source text.
   * @param {boolean} allowLineComments - True for SCSS line comments.
   * @param {number} lineOffset - Starting line offset for embedded style tags.
   * @returns {LintGuardViolation[]} Comment directive violations.
   */
  inspectCss: (relativeFile, source, allowLineComments, lineOffset = 0) => {
    /** @type {LintGuardViolation[]} */
    const violations = [];
    let i = 0;
    /** @type {string | undefined} */
    let quote;

    while (i < source.length) {
      const ch = source[i];
      if (quote !== undefined) {
        if (ch === "\\") {
          i += 2;
          continue;
        }
        if (ch === quote) {
          quote = undefined;
        }
        i += 1;
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
        continue;
      }

      if (ch === "/" && source[i + 1] === "*") {
        const end = source.indexOf("*/", i + 2);
        const stop = end === -1 ? source.length : end;
        const body = source.slice(i + 2, stop);
        commentGuard.pushCommentViolations(
          body,
          textHelpers.lineNumberForOffset(source, i) + lineOffset,
          relativeFile,
          false,
          violations
        );
        i = end === -1 ? source.length : end + 2;
        continue;
      }

      if (
        allowLineComments &&
        ch === "/" &&
        source[i + 1] === "/" &&
        (i === 0 || source[i - 1] !== ":")
      ) {
        const end = source.indexOf("\n", i + 2);
        const stop = end === -1 ? source.length : end;
        const body = source.slice(i + 2, stop);
        commentGuard.pushCommentViolations(
          body,
          textHelpers.lineNumberForOffset(source, i) + lineOffset,
          relativeFile,
          false,
          violations
        );
        i = stop;
        continue;
      }

      i += 1;
    }

    return violations;
  },

  /**
   * @param {string} source - Markdown or MDX source text.
   * @returns {string} Source with fenced code block lines blanked.
   */
  stripMarkdownFences: (source) => {
    const lines = source.split("\n");
    /** @type {string | undefined} */
    let activeFenceChar;
    let activeFenceLen = 0;

    return lines
      .map((line) => {
        const match = FENCE_RE.exec(line);
        const fence = match?.groups?.fence;

        if (activeFenceChar === undefined) {
          if (fence !== undefined && match !== null) {
            const [fenceChar] = fence;
            const rest = line.slice(match.index + match[0].length);
            if (!(fenceChar === "`" && rest.includes("`"))) {
              activeFenceChar = fenceChar;
              activeFenceLen = fence.length;
              return "";
            }
          }
          return line;
        }

        if (
          fence !== undefined &&
          match !== null &&
          fence.startsWith(activeFenceChar) &&
          fence.length >= activeFenceLen &&
          line.slice(match.index + match[0].length).trim() === ""
        ) {
          activeFenceChar = undefined;
          activeFenceLen = 0;
        }
        return "";
      })
      .join("\n");
  },

  /**
   * @param {string} text - Markdown text without fenced code blocks.
   * @returns {string} Text with inline backtick spans masked while keeping newlines.
   */
  stripInlineCodeSpans: (text) => {
    let out = "";
    let i = 0;

    while (i < text.length) {
      if (text[i] === "`") {
        let tickEnd = i;
        while (tickEnd < text.length && text[tickEnd] === "`") {
          tickEnd += 1;
        }
        const tickCount = tickEnd - i;
        const closer = "`".repeat(tickCount);
        let searchFrom = tickEnd;
        let closeIdx = -1;

        while (searchFrom < text.length) {
          const candidate = text.indexOf(closer, searchFrom);
          if (candidate === -1) {
            break;
          }
          const beforeOk = candidate === tickEnd || text[candidate - 1] !== "`";
          const afterOk =
            candidate + tickCount >= text.length ||
            text[candidate + tickCount] !== "`";
          if (beforeOk && afterOk) {
            closeIdx = candidate;
            break;
          }
          searchFrom = candidate + 1;
        }

        if (closeIdx !== -1) {
          const spanEnd = closeIdx + tickCount;
          for (let j = i; j < spanEnd; j += 1) {
            out += text[j] === "\n" ? "\n" : " ";
          }
          i = spanEnd;
          continue;
        }

        out += closer;
        i = tickEnd;
        continue;
      }

      out += text[i] ?? "";
      i += 1;
    }

    return out;
  },

  /**
   * @param {string} relativeFile - Repo-relative file path.
   * @param {string} source - HTML, Markdown, or MDX source text.
   * @param {string} ext - Lowercase file extension.
   * @returns {LintGuardViolation[]} Comment directive violations.
   */
  inspectMarkup: (relativeFile, source, ext) => {
    const scannable =
      ext === ".md" || ext === ".mdx"
        ? commentGuard.stripInlineCodeSpans(
            commentGuard.stripMarkdownFences(source)
          )
        : source;
    /** @type {LintGuardViolation[]} */
    const violations = [];

    for (const match of scannable.matchAll(HTML_COMMENT_RE)) {
      const body = match.groups?.body ?? "";
      commentGuard.pushCommentViolations(
        body,
        textHelpers.lineNumberForOffset(scannable, match.index),
        relativeFile,
        false,
        violations
      );
    }

    if (ext === ".mdx") {
      for (const match of scannable.matchAll(MDX_JSX_COMMENT_RE)) {
        const body = match.groups?.body ?? "";
        commentGuard.pushCommentViolations(
          body,
          textHelpers.lineNumberForOffset(scannable, match.index),
          relativeFile,
          true,
          violations
        );
      }
    }

    if (ext === ".html") {
      for (const match of scannable.matchAll(SCRIPT_BLOCK_RE)) {
        const body = match.groups?.body ?? "";
        const bodyOffset = match[0].indexOf(body);
        const offset =
          textHelpers.lineNumberForOffset(scannable, match.index + bodyOffset) -
          1;
        violations.push(
          ...commentGuard.inspectJsTs(relativeFile, body, ".js", offset)
        );
      }
      for (const match of scannable.matchAll(STYLE_BLOCK_RE)) {
        const body = match.groups?.body ?? "";
        const bodyOffset = match[0].indexOf(body);
        const offset =
          textHelpers.lineNumberForOffset(scannable, match.index + bodyOffset) -
          1;
        violations.push(
          ...commentGuard.inspectCss(relativeFile, body, false, offset)
        );
      }
    }

    return violations;
  },
};

const fsHelpers = {
  /**
   * @param {string} baseName - File basename.
   * @param {string} relativePath - POSIX repo-relative file path.
   * @returns {boolean} True when inline comment scanning should skip this file.
   */
  shouldSkipInlineCheck: (baseName, relativePath) => {
    if (SKIP_INLINE_BASENAMES.has(baseName)) {
      return true;
    }
    return SKIP_INLINE_PATH_PATTERNS.some((pattern) =>
      pattern.test(relativePath)
    );
  },

  /**
   * @param {string} rootDir - Resolved repository root path.
   * @param {string} currentDir - Current directory being walked.
   * @param {WalkedFile[]} results - Output array of walked files.
   * @returns {void} Recursively walks non-ignored files in deterministic order.
   */
  walkFiles: (rootDir, currentDir, results) => {
    const entries = readdirSync(currentDir, { withFileTypes: true }).toSorted(
      (left, right) => textHelpers.compareAscii(left.name, right.name)
    );

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".next-")) {
          fsHelpers.walkFiles(rootDir, fullPath, results);
        }
        continue;
      }
      if (entry.isFile()) {
        results.push({
          baseName: entry.name,
          ext: path.extname(entry.name).toLowerCase(),
          fullPath,
          relPath: path.relative(rootDir, fullPath).replaceAll(path.sep, "/"),
        });
      }
    }
  },

  /**
   * @returns {boolean} True when executed directly as a CLI entry point.
   */
  isDirectExecution: () => {
    const [, entry] = process.argv;
    if (entry === undefined || entry.length === 0) {
      return false;
    }
    try {
      return realpathSync(entry) === realpathSync(new URL(import.meta.url));
    } catch {
      return false;
    }
  },
};

export const { checkLintGuard } = {
  /**
   * @param {string} rootDir - Repository root directory to inspect.
   * @returns {LintGuardViolation[]} Sorted lint and format guard violations.
   */
  checkLintGuard: (rootDir) => {
    const resolvedRoot = path.resolve(rootDir);
    /** @type {WalkedFile[]} */
    const files = [];
    fsHelpers.walkFiles(resolvedRoot, resolvedRoot, files);

    /** @type {LintGuardViolation[]} */
    const violations = [];
    let oxlintConfigCount = 0;

    for (const { baseName, ext, fullPath, relPath } of files) {
      if (OXLINT_BASELINE_RE.test(baseName)) {
        violations.push({
          file: relPath,
          line: 1,
          message: "Oxlint baseline file is not allowed",
        });
        continue;
      }

      const isOxlintConfig = OXLINT_CONFIG_RE.test(baseName);
      const isOxfmtConfig = OXFMT_CONFIG_RE.test(baseName);
      const isJsTs = JS_TS_EXTENSIONS.has(ext);
      const isCss = CSS_EXTENSIONS.has(ext);
      const isMarkup = MARKUP_EXTENSIONS.has(ext);
      const checkInline =
        (isJsTs || isCss || isMarkup) &&
        !fsHelpers.shouldSkipInlineCheck(baseName, relPath);

      if (!(isOxlintConfig || isOxfmtConfig || checkInline)) {
        continue;
      }

      const content = readFileSync(fullPath, "utf-8");

      if (isOxlintConfig) {
        oxlintConfigCount += 1;
        violations.push(...oxlintGuard.inspect(relPath, content));
      }

      if (isOxfmtConfig) {
        violations.push(...oxfmtGuard.inspect(relPath, content));
      }

      if (checkInline && QUICK_DIRECTIVE_RE.test(content)) {
        if (isJsTs) {
          violations.push(...commentGuard.inspectJsTs(relPath, content, ext));
        } else if (isCss) {
          violations.push(
            ...commentGuard.inspectCss(relPath, content, ext === ".scss")
          );
        } else if (isMarkup) {
          violations.push(...commentGuard.inspectMarkup(relPath, content, ext));
        }
      }
    }

    if (oxlintConfigCount === 0) {
      violations.push({
        file: "oxlint.config.mts",
        line: 1,
        message:
          "Missing oxlint config file (expected oxlint.config.* or .oxlintrc.*)",
      });
    }

    return violations.toSorted(textHelpers.compareViolations);
  },
};

if (fsHelpers.isDirectExecution()) {
  const targetArg = process.argv.at(2);
  const targetDir =
    targetArg !== undefined && targetArg.length > 0
      ? path.resolve(targetArg)
      : process.cwd();
  const violations = checkLintGuard(targetDir);

  if (violations.length > 0) {
    for (const violation of violations) {
      process.stderr.write(
        `${violation.file}:${String(violation.line)}: ${violation.message}\n`
      );
    }
    process.exitCode = 1;
  }
}

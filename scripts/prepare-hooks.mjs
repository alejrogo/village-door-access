/// <reference types="node" />
/// <reference lib="es2023" />
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const KEEP_INTERNAL = new Set([".gitignore", "h", "husky.sh"]);

/** @type {((dir?: string) => string) | null} */
let husky = null;
try {
  const mod = await import("husky");
  husky = mod.default;
} catch (error) {
  if (!(
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ERR_MODULE_NOT_FOUND"
  )) {
    throw error;
  }
}

if (husky !== null) {
  const message = husky();
  if (message) {
    process.stdout.write(`${message}\n`);
  }
}

const hooksDir = path.resolve(".husky");
const shimDir = path.join(hooksDir, "_");
if (existsSync(shimDir)) {
  for (const name of readdirSync(shimDir)) {
    const hookPath = path.join(hooksDir, name);
    if (!(KEEP_INTERNAL.has(name) || existsSync(hookPath))) {
      rmSync(path.join(shimDir, name), { force: true, recursive: true });
    }
  }
}

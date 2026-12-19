import assert from "node:assert/strict";
import { test } from "node:test";

import { publicErrorMessage, rethrowPublic } from "../src/lib/public-error.ts";

const fallback = "Ha ocurrido un error inesperado. Recarga la página.";

test("publicErrorMessage keeps product copy Operators already see", () => {
  assert.equal(publicErrorMessage("No autorizado"), "No autorizado");
  assert.equal(publicErrorMessage("No hay ubicaciones"), "No hay ubicaciones");
  assert.equal(publicErrorMessage(new Error("No autorizado")), "No autorizado");
});

test("publicErrorMessage hides implementation details and non-string errors", () => {
  for (const internal of [
    "DATABASE_URL is required",
    "Can't reach database server at prisma",
    "connect ECONNREFUSED 127.0.0.1:5432",
    "ADMIN_PASSWORD invalid",
    "Missing session secret",
    "Unexpected stack overflow",
    "errno -61",
    "",
  ]) {
    assert.equal(publicErrorMessage(internal), fallback);
    assert.equal(publicErrorMessage(new Error(internal)), fallback);
  }
  assert.equal(publicErrorMessage(undefined), fallback);
  assert.equal(publicErrorMessage(null), fallback);
  assert.equal(publicErrorMessage(500), fallback);
  assert.equal(publicErrorMessage({ detail: "raw" }), fallback);
});

test("rethrowPublic replaces a DATABASE_URL throw so SSR cannot serialize it", () => {
  assert.throws(() => rethrowPublic(new Error("DATABASE_URL is required")), {
    message: fallback,
  });
});

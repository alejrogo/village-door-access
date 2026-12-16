import assert from "node:assert/strict";
import { test } from "node:test";

import {
  locationIdInput,
  locationNameInput,
  optionalLocationInput,
  passwordInput,
  registerVisitInput,
  renameLocationInput,
} from "../src/lib/access.input.ts";

const invalidInput = /Invalid input/u;
const invalidLocationId = /Invalid locationId/u;
const invalidName = /Invalid name/u;
const invalidPassword = /Invalid password/u;
const invalidWebsite = /Invalid website/u;

test("registerVisitInput rejects missing, non-string, and non-object inputs", () => {
  assert.throws(() => registerVisitInput("bad"), invalidInput);
  assert.throws(() => registerVisitInput([]), invalidInput);
  assert.throws(() => registerVisitInput({}), invalidLocationId);
  assert.throws(() => registerVisitInput({ name: "Ana" }), invalidLocationId);
  assert.throws(
    () => registerVisitInput({ locationId: "x", name: 1 }),
    invalidName
  );
  assert.throws(
    () => registerVisitInput({ locationId: "x", name: "Ana", website: 42 }),
    invalidWebsite
  );
});

test("registerVisitInput accepts a Visit payload with or without honeypot website", () => {
  assert.deepEqual(registerVisitInput({ locationId: "loc-1", name: "Ana" }), {
    locationId: "loc-1",
    name: "Ana",
  });
  assert.deepEqual(
    registerVisitInput({ locationId: "loc-1", name: "Ana", website: "" }),
    { locationId: "loc-1", name: "Ana", website: "" }
  );
});

test("optionalLocationInput accepts undefined, null, empty object, or string locationId", () => {
  assert.deepEqual(optionalLocationInput(undefined), {});
  assert.deepEqual(optionalLocationInput(null), {});
  assert.deepEqual(optionalLocationInput({}), {});
  assert.deepEqual(optionalLocationInput({ locationId: "loc-1" }), {
    locationId: "loc-1",
  });
  assert.throws(
    () => optionalLocationInput({ locationId: 123 }),
    invalidLocationId
  );
});

test("locationIdInput requires a string locationId", () => {
  assert.deepEqual(locationIdInput({ locationId: "loc-1" }), {
    locationId: "loc-1",
  });
  assert.throws(() => locationIdInput({}), invalidLocationId);
  assert.throws(() => locationIdInput({ locationId: null }), invalidLocationId);
});

test("passwordInput requires a string password", () => {
  assert.deepEqual(passwordInput({ password: "acceso1a" }), {
    password: "acceso1a",
  });
  assert.throws(() => passwordInput({}), invalidPassword);
  assert.throws(() => passwordInput({ password: 12_345_678 }), invalidPassword);
});

test("locationNameInput requires a string name", () => {
  assert.deepEqual(locationNameInput({ name: "Pabellón" }), {
    name: "Pabellón",
  });
  assert.throws(() => locationNameInput({}), invalidName);
  assert.throws(() => locationNameInput({ name: false }), invalidName);
});

test("renameLocationInput requires both string locationId and string name", () => {
  assert.deepEqual(
    renameLocationInput({ locationId: "loc-1", name: "Piscina" }),
    { locationId: "loc-1", name: "Piscina" }
  );
  assert.throws(
    () => renameLocationInput({ name: "Piscina" }),
    invalidLocationId
  );
  assert.throws(
    () => renameLocationInput({ locationId: "loc-1" }),
    invalidName
  );
});

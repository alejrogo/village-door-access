import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  clearLoginFailures,
  getAdminPassword,
  isLoginThrottled,
  issueAdminToken,
  LOGIN_MAX_FAILURES,
  recordLoginFailure,
  sessionSecret,
  signAdminToken,
  verifyAdminToken,
} from "../src/lib/admin-session-token.ts";

const savedPassword = process.env.ADMIN_PASSWORD;
const savedSecret = process.env.ADMIN_SESSION_SECRET;
const savedVercel = process.env.VERCEL;
const missingSessionSecret = /ADMIN_SESSION_SECRET/u;
const invalidAdminPassword = /ADMIN_PASSWORD/u;
const vercelRequiresPassword = /ADMIN_PASSWORD is required on Vercel/u;

afterEach(() => {
  if (savedPassword === undefined) {
    delete process.env.ADMIN_PASSWORD;
  } else {
    process.env.ADMIN_PASSWORD = savedPassword;
  }
  if (savedSecret === undefined) {
    delete process.env.ADMIN_SESSION_SECRET;
  } else {
    process.env.ADMIN_SESSION_SECRET = savedSecret;
  }
  if (savedVercel === undefined) {
    delete process.env.VERCEL;
  } else {
    process.env.VERCEL = savedVercel;
  }
});

test("demo preview signs without a committed access-preview-session-key", () => {
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_SESSION_SECRET;
  const secret = sessionSecret();
  assert.notEqual(secret, "access-preview-session-key");
  const token = issueAdminToken();
  assert.equal(verifyAdminToken(token, getAdminPassword(), secret), true);
});

test("production-unset session secret does not sign with a committed default", () => {
  process.env.ADMIN_PASSWORD = "operator1";
  delete process.env.ADMIN_SESSION_SECRET;
  assert.throws(() => sessionSecret(), missingSessionSecret);
  assert.throws(() => issueAdminToken(), missingSessionSecret);
});

test("invalid ADMIN_PASSWORD fails loud instead of locking Operators out", () => {
  process.env.ADMIN_PASSWORD = "short";
  process.env.ADMIN_SESSION_SECRET = "unit-test-session-secret";
  assert.throws(() => getAdminPassword(), invalidAdminPassword);
});

test("ADMIN_PASSWORD may include symbols", () => {
  process.env.ADMIN_PASSWORD = "acceso1!";
  process.env.ADMIN_SESSION_SECRET = "unit-test-session-secret";
  assert.equal(getAdminPassword(), "acceso1!");
});

test("cookie issued under one Password does not verify after it changes", () => {
  const secret = "unit-test-session-secret";
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = signAdminToken(exp, "oldpass01", secret);
  assert.equal(verifyAdminToken(token, "oldpass01", secret), true);
  assert.equal(verifyAdminToken(token, "newpass01", secret), false);
});

test("Vercel does not fall back to the local demo Password", () => {
  delete process.env.ADMIN_PASSWORD;
  process.env.VERCEL = "1";
  process.env.ADMIN_SESSION_SECRET = "unit-test-session-secret";
  assert.throws(() => getAdminPassword(), vercelRequiresPassword);
});

test("login throttle blocks after too many failures in the window", () => {
  const key = `throttle-test-${Date.now()}`;
  clearLoginFailures(key);
  for (let i = 0; i < LOGIN_MAX_FAILURES; i += 1) {
    recordLoginFailure(key);
  }
  assert.equal(isLoginThrottled(key), true);
  clearLoginFailures(key);
  assert.equal(isLoginThrottled(key), false);
});

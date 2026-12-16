import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { afterEach, test } from "node:test";

import {
  getAdminPassword,
  isDemoPassword,
  issueAdminToken,
  passwordsMatch,
  readSubmittedPassword,
  SESSION_HOURS,
  sessionSecret,
  signAdminToken,
  tokenIsAdminSession,
  verifyAdminToken,
} from "../src/lib/admin-session-token.ts";

const savedPassword = process.env.ADMIN_PASSWORD;
const savedSecret = process.env.ADMIN_SESSION_SECRET;
const missingSessionSecret = /ADMIN_SESSION_SECRET/u;
const invalidAdminPassword = /ADMIN_PASSWORD/u;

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

test("verifyAdminToken rejects expired, tampered, wrong-version, malformed, and wrong-secret tokens", () => {
  const secret = "unit-test-session-secret";
  const password = "operator1";
  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 10;

  const valid = signAdminToken(futureExp, password, secret);
  const expired = signAdminToken(pastExp, password, secret);
  const tampered = `${valid.slice(0, -1)}${valid.endsWith("a") ? "b" : "a"}`;
  const wrongVersion = valid.replace("v2.", "v1.");

  assert.equal(verifyAdminToken(expired, password, secret), false);
  assert.equal(verifyAdminToken(tampered, password, secret), false);
  assert.equal(verifyAdminToken(wrongVersion, password, secret), false);
  assert.equal(verifyAdminToken(valid, password, "other-secret"), false);
  assert.equal(
    verifyAdminToken("v2.not-a-number.mac", password, secret),
    false
  );
  assert.equal(verifyAdminToken("only-two.parts", password, secret), false);
  assert.equal(verifyAdminToken("v2..mac", password, secret), false);
  assert.equal(
    verifyAdminToken(`v2.${futureExp}.short`, password, secret),
    false
  );
});

test("readSubmittedPassword normalizes valid input and returns an error for invalid lengths", () => {
  assert.equal(readSubmittedPassword("acceso1a"), "acceso1a");
  assert.equal(readSubmittedPassword("ａｃｃｅｓｏ１ａ"), "acceso1a");

  const tooShort = readSubmittedPassword("short");
  assert.equal(typeof tooShort, "object");
  assert.ok("error" in tooShort);

  const tooLong = readSubmittedPassword("a".repeat(129));
  assert.equal(typeof tooLong, "object");
  assert.ok("error" in tooLong);
});

test("admin-session-token fails loud at import when ADMIN_PASSWORD is set without ADMIN_SESSION_SECRET", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--import",
      "./scripts/register-alias.mjs",
      "--input-type=module",
      "-e",
      'import "./src/lib/admin-session-token.ts";',
    ],
    {
      encoding: "utf-8",
      env: { ADMIN_PASSWORD: "operator1" },
    }
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr ?? "", missingSessionSecret);
});

test("passwordsMatch compares equal and unequal Passwords safely", () => {
  assert.equal(passwordsMatch("acceso1a", "acceso1a"), true);
  assert.equal(passwordsMatch("acceso1a", "acceso1b"), false);
  assert.equal(passwordsMatch("short", "much-longer-password"), false);
});

test("isDemoPassword reflects whether ADMIN_PASSWORD is blank or set", () => {
  delete process.env.ADMIN_PASSWORD;
  assert.equal(isDemoPassword(), true);

  process.env.ADMIN_PASSWORD = "   ";
  assert.equal(isDemoPassword(), true);

  process.env.ADMIN_PASSWORD = "operator1";
  assert.equal(isDemoPassword(), false);
});

test("issueAdminToken sets a 12-hour expiry and tokenIsAdminSession validates tokens", () => {
  process.env.ADMIN_PASSWORD = "operator1";
  process.env.ADMIN_SESSION_SECRET = "unit-test-session-secret";
  const nowSeconds = Math.floor(Date.now() / 1000);
  const token = issueAdminToken(nowSeconds);
  const [, expStr] = token.split(".");
  assert.equal(Number(expStr), nowSeconds + SESSION_HOURS * 60 * 60);

  assert.equal(tokenIsAdminSession(token), true);
  assert.equal(tokenIsAdminSession(undefined), false);
  assert.equal(tokenIsAdminSession(""), false);
  assert.equal(
    tokenIsAdminSession(
      issueAdminToken(nowSeconds - SESSION_HOURS * 60 * 60 - 5)
    ),
    false
  );
});

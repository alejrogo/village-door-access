/**
 * Shared-Password session crypto. Cookie I/O lives in admin-session.server.ts.
 * v1 Operator auth is one Password, not per-person identity.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { parsePassword } from "@/lib/access.rules";

export const SESSION_HOURS = 12;
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Local `pnpm dev` only. Vercel must set ADMIN_PASSWORD — this value is public. */
const DEMO_PASSWORD = "acceso1a";

const loginFailures = new Map<string, { count: number; resetAt: number }>();

export const isDemoPassword = (): boolean =>
  !process.env.VERCEL && !process.env.ADMIN_PASSWORD?.trim();

export const getAdminPassword = (): string => {
  const fromEnv = process.env.ADMIN_PASSWORD?.trim();
  if (fromEnv && fromEnv.length > 0) {
    const parsed = parsePassword(fromEnv);
    if (typeof parsed !== "string") {
      throw new TypeError(
        "ADMIN_PASSWORD must be at least 8 characters (at most 128)."
      );
    }
    return parsed;
  }
  if (process.env.VERCEL) {
    throw new Error("ADMIN_PASSWORD is required on Vercel.");
  }
  return DEMO_PASSWORD;
};

export const isLoginThrottled = (key: string, now = Date.now()): boolean => {
  const bucket = loginFailures.get(key);
  if (!bucket) {
    return false;
  }
  if (bucket.resetAt <= now) {
    loginFailures.delete(key);
    return false;
  }
  return bucket.count >= LOGIN_MAX_FAILURES;
};

export const recordLoginFailure = (key: string, now = Date.now()): void => {
  const bucket = loginFailures.get(key);
  if (!bucket || bucket.resetAt <= now) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  bucket.count += 1;
};

export const clearLoginFailures = (key: string): void => {
  loginFailures.delete(key);
};

/**
 * HMAC key for Operator cookies.
 * Demo preview (ADMIN_PASSWORD unset) derives a process key from the demo Password.
 * When ADMIN_PASSWORD is set, ADMIN_SESSION_SECRET is required — no committed default.
 */
export const sessionSecret = (): string => {
  const fromEnv = process.env.ADMIN_SESSION_SECRET?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  if (isDemoPassword()) {
    return createHmac("sha256", DEMO_PASSWORD)
      .update("village-door-demo-session")
      .digest("hex");
  }
  throw new Error(
    "ADMIN_SESSION_SECRET is required when ADMIN_PASSWORD is set."
  );
};

export const passwordsMatch = (input: string, expected: string): boolean => {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
};

export const readSubmittedPassword = (
  raw: string
): string | { error: string } => parsePassword(raw);

const passwordDigest = (password: string): string =>
  createHash("sha256").update(password).digest("hex");

const equalMac = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
};

export const signAdminToken = (
  exp: number,
  password: string,
  secret: string
): string => {
  const body = `v2.${exp}`;
  const mac = createHmac("sha256", secret)
    .update(`${body}.${passwordDigest(password)}`)
    .digest("base64url");
  return `${body}.${mac}`;
};

export const verifyAdminToken = (
  token: string,
  password: string,
  secret: string
): boolean => {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return false;
  }
  const [version, expStr, mac] = parts;
  if (version !== "v2" || !expStr || !mac) {
    return false;
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() / 1000 > exp) {
    return false;
  }
  const expected = createHmac("sha256", secret)
    .update(`v2.${expStr}.${passwordDigest(password)}`)
    .digest("base64url");
  return equalMac(mac, expected);
};

export const issueAdminToken = (nowSeconds = Date.now() / 1000): string => {
  const exp = Math.floor(nowSeconds) + SESSION_HOURS * 60 * 60;
  return signAdminToken(exp, getAdminPassword(), sessionSecret());
};

export const tokenIsAdminSession = (token: string | undefined): boolean => {
  if (!token) {
    return false;
  }
  return verifyAdminToken(token, getAdminPassword(), sessionSecret());
};

// Fail loud as soon as the server module loads when production Password is set
// without a valid shape or without ADMIN_SESSION_SECRET, and when Vercel is
// missing ADMIN_PASSWORD (no public demo Password on preview/production).
if (
  typeof window === "undefined" &&
  (process.env.ADMIN_PASSWORD?.trim() || process.env.VERCEL)
) {
  getAdminPassword();
  sessionSecret();
}

/**
 * v1 Operator auth is a shared Password (ADMIN_PASSWORD), not per-person identity.
 * Chosen for village usability: the town hall can hand over one secret.
 * This is not strong authentication. Do not treat it as multi-user security.
 */
import { createHash } from "node:crypto";

import {
  deleteCookie,
  getCookie,
  getRequestIP,
  getRequestProtocol,
  getRequestUrl,
  setCookie,
} from "@tanstack/react-start/server";

import {
  issueAdminToken,
  SESSION_HOURS,
  tokenIsAdminSession,
} from "@/lib/admin-session-token";
import { normalizeSiteOrigin } from "@/lib/agent-readiness";

const COOKIE = "access_admin";

export const isAdminSession = (): boolean =>
  tokenIsAdminSession(getCookie(COOKIE));

export const writeAdminSession = (): void => {
  setCookie(COOKIE, issueAdminToken(), {
    httpOnly: true,
    maxAge: SESSION_HOURS * 60 * 60,
    path: "/",
    sameSite: "lax",
    secure: getRequestProtocol() === "https",
  });
};

export const clearAdminSession = (): void => {
  deleteCookie(COOKIE, { path: "/" });
};

export const requireAdmin = (): void => {
  if (!isAdminSession()) {
    throw new Error("No autorizado");
  }
};

/** Hash of the caller IP for login throttling. Does not store the raw address. */
export const clientThrottleKey = (): string => {
  let ip = "unknown";
  try {
    ip = getRequestIP({ xForwardedFor: true })?.trim() || "unknown";
  } catch {
    ip = "unknown";
  }
  return createHash("sha256").update(`login:${ip}`).digest("hex");
};

export const getRequestOrigin = (): string => {
  try {
    return normalizeSiteOrigin(getRequestUrl().origin);
  } catch {
    return "http://127.0.0.1:8080";
  }
};

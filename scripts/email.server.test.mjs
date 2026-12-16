import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { isEmailConfigured, sendVisitEmail } from "../src/lib/email.server.ts";

const savedEmail = process.env.NOTIFY_EMAIL;
const savedKey = process.env.RESEND_API_KEY;
const savedFrom = process.env.NOTIFY_FROM;

afterEach(() => {
  if (savedEmail === undefined) {
    delete process.env.NOTIFY_EMAIL;
  } else {
    process.env.NOTIFY_EMAIL = savedEmail;
  }
  if (savedKey === undefined) {
    delete process.env.RESEND_API_KEY;
  } else {
    process.env.RESEND_API_KEY = savedKey;
  }
  if (savedFrom === undefined) {
    delete process.env.NOTIFY_FROM;
  } else {
    process.env.NOTIFY_FROM = savedFrom;
  }
});

test("isEmailConfigured requires both NOTIFY_EMAIL and RESEND_API_KEY", () => {
  delete process.env.NOTIFY_EMAIL;
  delete process.env.RESEND_API_KEY;
  assert.equal(isEmailConfigured(), false);

  process.env.NOTIFY_EMAIL = "operador@example.com";
  assert.equal(isEmailConfigured(), false);

  process.env.RESEND_API_KEY = "   ";
  assert.equal(isEmailConfigured(), false);

  process.env.RESEND_API_KEY = "re_test_key";
  assert.equal(isEmailConfigured(), true);
});

test("sendVisitEmail skips network when Notice env vars are unset", async () => {
  delete process.env.NOTIFY_EMAIL;
  delete process.env.RESEND_API_KEY;
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = () => {
    called = true;
    throw new Error("should not call fetch");
  };

  let result;
  try {
    result = await sendVisitEmail({
      code: "1234",
      locationName: "Acceso 1",
      name: "Ana",
      visitedAt: "2026-06-15T10:30:00.000Z",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(called, false);
  assert.deepEqual(result, { error: "not_configured", sent: false });
});

test("sendVisitEmail posts the Visit Notice payload and honors NOTIFY_FROM", async () => {
  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.NOTIFY_FROM = "Ayuntamiento <aviso@example.com>";
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedInit;
  globalThis.fetch = (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return Response.json({ id: "email_1" }, { status: 200 });
  };

  let result;
  try {
    result = await sendVisitEmail({
      code: "4821",
      locationName: "Pabellón",
      name: "María López",
      visitedAt: "2026-06-15T10:30:00.000Z",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(result, { sent: true });
  assert.equal(capturedUrl, "https://api.resend.com/emails");
  assert.equal(capturedInit.method, "POST");
  assert.equal(capturedInit.headers.Authorization, "Bearer re_test_key");
  const payload = JSON.parse(capturedInit.body);
  assert.equal(payload.from, "Ayuntamiento <aviso@example.com>");
  assert.deepEqual(payload.to, ["operador@example.com"]);
  assert.equal(payload.subject, "Visita — María López · Pabellón");
  assert.match(payload.text, /Nombre: María López/u);
  assert.match(payload.text, /Ubicación: Pabellón/u);
  assert.match(payload.text, /Código usado: 4821/u);
});

test("sendVisitEmail uses the default sender when NOTIFY_FROM is unset", async () => {
  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  delete process.env.NOTIFY_FROM;
  const originalFetch = globalThis.fetch;
  let capturedBody = "";
  globalThis.fetch = (_url, init) => {
    capturedBody = init.body;
    return Response.json({ id: "email_2" }, { status: 200 });
  };

  let result;
  try {
    result = await sendVisitEmail({
      code: "1234",
      locationName: "Acceso 1",
      name: "Ana",
      visitedAt: "2026-06-15T10:30:00.000Z",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(result, { sent: true });
  assert.equal(JSON.parse(capturedBody).from, "Acceso <acceso@localhost>");
});

test("failed Notice stores only the Resend status, not the response body", async () => {
  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () =>
    Response.json({ message: "re_test_key leaked" }, { status: 403 });

  let result;
  try {
    result = await sendVisitEmail({
      code: "1234",
      locationName: "Acceso 1",
      name: "Ana",
      visitedAt: new Date().toISOString(),
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(result, { error: "resend_403", sent: false });
});

test("a transport failure does not persist the thrown message", async () => {
  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:443");
  };

  let result;
  try {
    result = await sendVisitEmail({
      code: "1234",
      locationName: "Acceso 1",
      name: "Ana",
      visitedAt: new Date().toISOString(),
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(result, { error: "send_failed", sent: false });
});

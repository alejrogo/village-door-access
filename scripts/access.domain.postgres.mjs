import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after as afterAll, test } from "node:test";

import { FIRST_LOCATION_ID } from "../src/lib/access.rules.ts";
import {
  adminLoginImpl,
  archiveLocationRecord,
  createLocationRecord,
  getPublicStateImpl,
  listAccessCodesRecord,
  listVisitsRecord,
  purgeExpiredVisits,
  registerVisitImpl,
  renameLocationRecord,
  restoreLocationRecord,
  rotateAccessCode,
  rotateLocationCodeRecord,
} from "../src/lib/access.server.ts";
import { getPrisma } from "../src/lib/db.ts";

const lastLocationError = /al menos una ubicación/u;
const fourDigits = /^\d{4}$/u;

const uniqueLabel = (prefix) =>
  `${prefix} ${randomUUID().slice(0, 8).replaceAll(/\d/gu, "x")}`;

const removeTestLocation = async (locationId) => {
  const prisma = getPrisma();
  await prisma.visit.deleteMany({ where: { locationId } });
  await prisma.accessCode.deleteMany({ where: { locationId } });
  await prisma.location.deleteMany({ where: { id: locationId } });
};

afterAll(async () => {
  await getPrisma().$disconnect();
});

test("purgeExpiredVisits erases old Visit rows and does not decrement Visit count", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  await prisma.location.update({
    data: { visitCount: 7 },
    where: { id: FIRST_LOCATION_ID },
  });
  const oldId = randomUUID();
  const recentId = randomUUID();
  await prisma.visit.create({
    data: {
      accessCode: "0000",
      id: oldId,
      locationId: FIRST_LOCATION_ID,
      visitedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      visitorName: "Ana Antigua",
    },
  });
  await prisma.visit.create({
    data: {
      accessCode: "0000",
      id: recentId,
      locationId: FIRST_LOCATION_ID,
      visitedAt: new Date(),
      visitorName: "Ana Reciente",
    },
  });

  try {
    await purgeExpiredVisits();

    const remaining = await prisma.visit.findMany({
      orderBy: { id: "asc" },
      select: { id: true },
      where: { id: { in: [oldId, recentId] } },
    });
    assert.deepEqual(
      remaining.map((row) => row.id),
      [recentId]
    );
    const count = await prisma.location.findUnique({
      select: { visitCount: true },
      where: { id: FIRST_LOCATION_ID },
    });
    assert.equal(count?.visitCount, 7);
  } finally {
    await prisma.visit.deleteMany({
      where: { id: { in: [oldId, recentId] } },
    });
  }
});

test("archiveLocationRecord refuses the last remaining active Location", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const others = await prisma.location.findMany({
    select: { archivedAt: true, id: true },
    where: { id: { not: FIRST_LOCATION_ID } },
  });

  try {
    await prisma.location.update({
      data: { archivedAt: null },
      where: { id: FIRST_LOCATION_ID },
    });
    if (others.length > 0) {
      await prisma.location.updateMany({
        data: { archivedAt: new Date() },
        where: { id: { in: others.map((row) => row.id) } },
      });
    }

    const first = await archiveLocationRecord(FIRST_LOCATION_ID);
    assert.equal(first.ok, false);
    assert.match(first.error, lastLocationError);
    const stillActive = await prisma.location.count({
      where: { archivedAt: null, id: FIRST_LOCATION_ID },
    });
    assert.equal(stillActive, 1);
  } finally {
    await Promise.all(
      others.map((row) =>
        prisma.location.update({
          data: { archivedAt: row.archivedAt },
          where: { id: row.id },
        })
      )
    );
  }
});

test("registerVisitImpl persists the Visit and increments Visit count before Notice", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const before = await prisma.location.findUnique({
    select: { visitCount: true },
    where: { id: FIRST_LOCATION_ID },
  });
  const previous = before?.visitCount ?? 0;
  const name = uniqueLabel("Visitante");

  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => {
    fetchCalls += 1;
    throw new Error("resend_down");
  };

  let result;
  try {
    result = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name,
    });
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_API_KEY;
  }

  try {
    assert.equal(result.ok, true);
    assert.equal(result.emailSent, false);
    assert.match(result.code, fourDigits);
    assert.equal(fetchCalls, 1);
    const rows = await prisma.visit.findMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: name },
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.emailSent, false);
    assert.equal(rows[0]?.emailError, "send_failed");
    const after = await prisma.location.findUnique({
      select: { visitCount: true },
      where: { id: FIRST_LOCATION_ID },
    });
    assert.equal(after?.visitCount, previous + 1);
  } finally {
    await prisma.visit.deleteMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: name },
    });
  }
});

test("registerVisitImpl records emailSent and resend status errors on the Visit row", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const okName = uniqueLabel("AvisoOk");
  const errName = uniqueLabel("AvisoErr");

  process.env.NOTIFY_EMAIL = "operador@example.com";
  process.env.RESEND_API_KEY = "re_test_key";
  const originalFetch = globalThis.fetch;

  try {
    globalThis.fetch = () => Response.json({ id: "mail_1" }, { status: 200 });
    const okResult = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name: okName,
    });
    assert.equal(okResult.ok, true);
    assert.equal(okResult.emailSent, true);

    globalThis.fetch = () =>
      Response.json({ message: "forbidden" }, { status: 403 });
    const errResult = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name: errName,
    });
    assert.equal(errResult.ok, true);
    assert.equal(errResult.emailSent, false);

    const okRow = await prisma.visit.findFirst({
      where: { locationId: FIRST_LOCATION_ID, visitorName: okName },
    });
    assert.equal(okRow?.emailSent, true);
    assert.equal(okRow?.emailError, null);

    const errRow = await prisma.visit.findFirst({
      where: { locationId: FIRST_LOCATION_ID, visitorName: errName },
    });
    assert.equal(errRow?.emailSent, false);
    assert.equal(errRow?.emailError, "resend_403");
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.NOTIFY_EMAIL;
    delete process.env.RESEND_API_KEY;
    await prisma.visit.deleteMany({
      where: {
        locationId: FIRST_LOCATION_ID,
        visitorName: { in: [okName, errName] },
      },
    });
  }
});

test("registerVisitImpl rejects honeypot, invalid names, and unavailable Locations", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const before = await prisma.location.findUnique({
    select: { visitCount: true },
    where: { id: FIRST_LOCATION_ID },
  });
  const previous = before?.visitCount ?? 0;

  const bot = await registerVisitImpl({
    locationId: FIRST_LOCATION_ID,
    name: "Ana Bot",
    website: "https://spam.example",
  });
  assert.equal(bot.ok, false);

  const tooShort = await registerVisitImpl({
    locationId: FIRST_LOCATION_ID,
    name: " A ",
  });
  assert.equal(tooShort.ok, false);

  const tooLong = await registerVisitImpl({
    locationId: FIRST_LOCATION_ID,
    name: "a".repeat(81),
  });
  assert.equal(tooLong.ok, false);

  const withDigits = await registerVisitImpl({
    locationId: FIRST_LOCATION_ID,
    name: "Ana 123",
  });
  assert.equal(withDigits.ok, false);

  const missingLocation = await registerVisitImpl({
    locationId: "00000000-0000-4000-8000-999999999999",
    name: "Ana López",
  });
  assert.equal(missingLocation.ok, false);

  const after = await prisma.location.findUnique({
    select: { visitCount: true },
    where: { id: FIRST_LOCATION_ID },
  });
  assert.equal(after?.visitCount, previous);
});

test("registerVisitImpl normalizes Spanish Visitor names with accents, apostrophes, and hyphens", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const rawName = `  María   O'Connor-Pérez ${randomUUID().slice(0, 4).replaceAll(/\d/gu, "a")}  `;
  const normalized = rawName.replaceAll(/\s+/gu, " ").trim();

  try {
    const result = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name: rawName,
    });
    assert.equal(result.ok, true);
    const saved = await prisma.visit.findFirst({
      where: { locationId: FIRST_LOCATION_ID, visitorName: normalized },
    });
    assert.equal(saved?.visitorName, normalized);
  } finally {
    await prisma.visit.deleteMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: normalized },
    });
  }
});

test("getPublicStateImpl does not send a stale Location sticker to another door", async () => {
  const open = await getPublicStateImpl();
  assert.ok(open.selectedLocationId);
  const unknown = await getPublicStateImpl({
    locationId: "00000000-0000-4000-8000-999999999999",
  });
  assert.equal(unknown.selectedLocationId, null);
  assert.ok(unknown.locations.length > 0);
});

test("a repeated name within 90 seconds at the same Location is one Visit, but counts at another Location or after 90 seconds", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const created = await createLocationRecord(uniqueLabel("Pista"));
  assert.equal(created.ok, true);
  const secondLocationId = created.location.id;
  const name = uniqueLabel("Repetida");

  try {
    const beforeFirst = await prisma.location.findUnique({
      select: { visitCount: true },
      where: { id: FIRST_LOCATION_ID },
    });
    const first = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name,
    });
    const duplicate = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name,
    });
    const otherDoor = await registerVisitImpl({
      locationId: secondLocationId,
      name,
    });

    assert.equal(first.ok, true);
    assert.equal(duplicate.ok, true);
    assert.equal(otherDoor.ok, true);

    const rowsFirst = await prisma.visit.findMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: name },
    });
    assert.equal(rowsFirst.length, 1);

    const rowsSecond = await prisma.visit.findMany({
      where: { locationId: secondLocationId, visitorName: name },
    });
    assert.equal(rowsSecond.length, 1);

    await prisma.visit.update({
      data: { visitedAt: new Date(Date.now() - 120 * 1000) },
      where: { id: rowsFirst[0].id },
    });
    const later = await registerVisitImpl({
      locationId: FIRST_LOCATION_ID,
      name,
    });
    assert.equal(later.ok, true);

    const rowsAfterWindow = await prisma.visit.findMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: name },
    });
    assert.equal(rowsAfterWindow.length, 2);

    const afterFirst = await prisma.location.findUnique({
      select: { visitCount: true },
      where: { id: FIRST_LOCATION_ID },
    });
    assert.equal(afterFirst?.visitCount, (beforeFirst?.visitCount ?? 0) + 2);
  } finally {
    await prisma.visit.deleteMany({
      where: { locationId: FIRST_LOCATION_ID, visitorName: name },
    });
    await removeTestLocation(secondLocationId);
  }
});

test("opening the Visitor page erases Visit names older than 90 days (RGPD storage limitation)", async () => {
  await getPublicStateImpl();
  const prisma = getPrisma();
  const oldId = randomUUID();
  await prisma.visit.create({
    data: {
      accessCode: "0000",
      id: oldId,
      locationId: FIRST_LOCATION_ID,
      visitedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      visitorName: "Ana Caducada",
    },
  });

  await getPublicStateImpl();

  const left = await prisma.visit.count({ where: { id: oldId } });
  assert.equal(left, 0);
});

test("rotateAccessCode and listAccessCodesRecord maintain one open Access Code History row and refuse archived or missing Locations", async () => {
  const created = await createLocationRecord(uniqueLabel("Rotacion"));
  assert.equal(created.ok, true);
  const locationId = created.location.id;
  const prisma = getPrisma();

  try {
    const initialHistory = await listAccessCodesRecord(locationId);
    assert.equal(initialHistory.codes.length, 1);
    assert.equal(initialHistory.codes[0]?.endedAt, null);

    const rotated = await rotateAccessCode(locationId);
    assert.match(rotated.code, fourDigits);

    const loc = await prisma.location.findUnique({
      where: { id: locationId },
    });
    assert.equal(loc?.currentCode, rotated.code);

    const history = await listAccessCodesRecord(locationId);
    assert.equal(history.codes.length, 2);
    const openRows = history.codes.filter((row) => row.endedAt === null);
    assert.equal(openRows.length, 1);
    assert.equal(openRows[0]?.code, rotated.code);
    assert.equal(history.codes.filter((row) => row.endedAt !== null).length, 1);

    const archived = await archiveLocationRecord(locationId);
    assert.equal(archived.ok, true);
    await assert.rejects(
      () => rotateLocationCodeRecord(locationId),
      /Restaura la ubicación/u
    );
    await assert.rejects(
      () => rotateLocationCodeRecord("00000000-0000-4000-8000-999999999999"),
      /no existe/u
    );
  } finally {
    await removeTestLocation(locationId);
  }
});

test("Location lifecycle: create, rename, archive, reject Visit while archived, and restore", async () => {
  await getPublicStateImpl();
  const nameA = uniqueLabel("Pabellon");
  const nameB = uniqueLabel("Piscina");
  const createdA = await createLocationRecord(`  ${nameA}  `);
  assert.equal(createdA.ok, true);
  const locId = createdA.location.id;

  try {
    assert.equal(createdA.location.name, nameA);
    assert.equal(createdA.location.archived, false);

    const dup = await createLocationRecord(nameA);
    assert.equal(dup.ok, false);

    const invalid = await createLocationRecord("A");
    assert.equal(invalid.ok, false);

    const renamed = await renameLocationRecord(locId, nameB);
    assert.equal(renamed.ok, true);
    assert.equal(renamed.location.name, nameB);
    const renameClash = await renameLocationRecord(locId, "Acceso 1");
    assert.equal(renameClash.ok, false);
    const renameMissing = await renameLocationRecord(
      "00000000-0000-4000-8000-999999999999",
      uniqueLabel("Ausente")
    );
    assert.equal(renameMissing.ok, false);

    const visit = await registerVisitImpl({
      locationId: locId,
      name: uniqueLabel("Socie"),
    });
    assert.equal(visit.ok, true);

    const archived = await archiveLocationRecord(locId);
    assert.equal(archived.ok, true);
    const archivedAgain = await archiveLocationRecord(locId);
    assert.equal(archivedAgain.ok, true);
    const archiveMissing = await archiveLocationRecord(
      "00000000-0000-4000-8000-999999999999"
    );
    assert.equal(archiveMissing.ok, false);

    const publicWhileArchived = await getPublicStateImpl({ locationId: locId });
    assert.equal(publicWhileArchived.selectedLocationId, null);
    assert.equal(
      publicWhileArchived.locations.some((row) => row.id === locId),
      false
    );

    const visitWhileArchived = await registerVisitImpl({
      locationId: locId,
      name: uniqueLabel("Bloqueada"),
    });
    assert.equal(visitWhileArchived.ok, false);

    const restored = await restoreLocationRecord(locId);
    assert.equal(restored.ok, true);
    const restoreMissing = await restoreLocationRecord(
      "00000000-0000-4000-8000-999999999999"
    );
    assert.equal(restoreMissing.ok, false);

    const publicAfterRestore = await getPublicStateImpl({ locationId: locId });
    assert.equal(publicAfterRestore.selectedLocationId, locId);

    const visitList = await listVisitsRecord(locId);
    assert.equal(visitList.todayCount, 1);
    assert.equal(visitList.totalCount, 1);
    assert.equal(visitList.visits.length, 1);
  } finally {
    await removeTestLocation(locId);
  }
});

test("listVisitsRecord separates today Visits from lifetime Visit count after 90-day purge", async () => {
  const created = await createLocationRecord(uniqueLabel("Conteo"));
  assert.equal(created.ok, true);
  const locationId = created.location.id;
  const prisma = getPrisma();

  try {
    await prisma.visit.create({
      data: {
        accessCode: "1111",
        id: randomUUID(),
        locationId,
        visitedAt: new Date(Date.now() - 95 * 24 * 60 * 60 * 1000),
        visitorName: "Antigua",
      },
    });
    await prisma.location.update({
      data: { visitCount: 10 },
      where: { id: locationId },
    });
    const todayVisit = await registerVisitImpl({
      locationId,
      name: uniqueLabel("Hoy"),
    });
    assert.equal(todayVisit.ok, true);

    const summary = await listVisitsRecord(locationId);
    assert.equal(summary.todayCount, 1);
    assert.equal(summary.totalCount, 11);
    assert.equal(summary.visits.length, 1);
  } finally {
    await removeTestLocation(locationId);
  }
});

test("adminLoginImpl rejects short and incorrect Passwords", () => {
  const tooShort = adminLoginImpl({ password: "short" });
  assert.equal(tooShort.ok, false);

  const wrong = adminLoginImpl({ password: "wrong-password-123" });
  assert.deepEqual(wrong, { error: "Contraseña incorrecta.", ok: false });
});

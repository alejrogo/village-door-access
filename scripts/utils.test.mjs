import assert from "node:assert/strict";
import { test } from "node:test";

import { cn, formatDateTime, formatShortDateTime } from "../src/lib/utils.ts";

test("formatDateTime formats UTC timestamps in Europe/Madrid (Spanish)", () => {
  const summer = formatDateTime("2026-06-15T10:30:00.000Z");
  assert.match(summer, /15/u);
  assert.match(summer, /junio/iu);
  assert.match(summer, /2026/u);
  assert.match(summer, /12:30/u);

  const winter = formatDateTime("2026-01-15T10:30:00.000Z");
  assert.match(winter, /15/u);
  assert.match(winter, /enero/iu);
  assert.match(winter, /11:30/u);
});

test("formatShortDateTime formats short Spanish date and time in Europe/Madrid", () => {
  const formatted = formatShortDateTime("2026-06-15T10:30:00.000Z");
  assert.match(formatted, /15/u);
  assert.match(formatted, /jun/iu);
  assert.match(formatted, /12:30/u);
});

test("date formatters return unparseable strings unchanged", () => {
  assert.equal(formatDateTime("not-a-date"), "not-a-date");
  assert.equal(formatShortDateTime("not-a-date"), "not-a-date");
});

test("cn drops falsy entries and resolves conflicting Tailwind classes", () => {
  assert.equal(cn("px-2", false, undefined, "py-1"), "px-2 py-1");
  assert.equal(cn("px-2 py-1", "px-4"), "py-1 px-4");
});

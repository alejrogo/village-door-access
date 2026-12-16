import assert from "node:assert/strict";
import { test } from "node:test";

import {
  locationPickerMode,
  parseLocationName,
  parsePassword,
} from "../src/lib/access.rules.ts";

test("parsePassword rejects a 7-character value", () => {
  const result = parsePassword("abc12xy");
  assert.equal(typeof result, "object");
  assert.ok("error" in result);
});

test("parsePassword accepts symbols in a standard Password", () => {
  const result = parsePassword("acceso1!");
  assert.equal(result, "acceso1!");
});

test("parsePassword accepts eight letters and digits", () => {
  const result = parsePassword("acceso1a");
  assert.equal(result, "acceso1a");
});

test("parsePassword accepts an exact 128-character Password and rejects 129", () => {
  const maxValid = "a".repeat(128);
  assert.equal(parsePassword(maxValid), maxValid);
  const result = parsePassword(`${maxValid}!`);
  assert.equal(typeof result, "object");
  assert.ok("error" in result);
});

test("parsePassword normalizes Unicode input with NFKC", () => {
  assert.equal(parsePassword("ａｃｃｅｓｏ１ａ"), "acceso1a");
});

test("parseLocationName trims, collapses whitespace, and enforces 2..40 characters", () => {
  assert.equal(parseLocationName("  Pabellón   Norte  "), "Pabellón Norte");
  assert.equal(parseLocationName("AB"), "AB");
  assert.equal(parseLocationName("x".repeat(40)), "x".repeat(40));

  for (const invalid of ["", "   ", "A", "x".repeat(41)]) {
    const result = parseLocationName(invalid);
    assert.equal(typeof result, "object");
    assert.ok("error" in result);
  }
});

test("locationPickerMode switches from tabs to select at mobile 4+ and desktop 7+", () => {
  assert.equal(locationPickerMode(1, "mobile"), "tabs");
  assert.equal(locationPickerMode(3, "mobile"), "tabs");
  assert.equal(locationPickerMode(4, "mobile"), "select");

  assert.equal(locationPickerMode(1, "desktop"), "tabs");
  assert.equal(locationPickerMode(6, "desktop"), "tabs");
  assert.equal(locationPickerMode(7, "desktop"), "select");
});

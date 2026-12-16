import assert from "node:assert/strict";
import { test } from "node:test";

import {
  encodeLocationQr,
  locationQrPath,
  locationVisitUrl,
  stickerFilename,
} from "../src/lib/location-qr.ts";

const fourDigitPng = /^\d{4}\.png$/u;
const svgModulePath = /^(?:M\d+ \d+h1v1h-1z)+$/u;

test("locationVisitUrl focuses a Location and does not carry an Access Code", () => {
  const url = locationVisitUrl(
    "https://acceso.example",
    "00000000-0000-4000-8000-000000000001"
  );
  const parsed = new URL(url);
  assert.equal(parsed.origin, "https://acceso.example");
  assert.equal(parsed.pathname, "/");
  assert.equal(
    parsed.searchParams.get("location"),
    "00000000-0000-4000-8000-000000000001"
  );
  assert.deepEqual([...parsed.searchParams.keys()], ["location"]);
});

test("stickerFilename strips diacritics, trims separators, falls back, and is not an Access Code", () => {
  assert.equal(stickerFilename("Acceso 1"), "qr-acceso-1.png");
  assert.equal(
    stickerFilename("  Pabellón Deportivo! "),
    "qr-pabellon-deportivo.png"
  );
  assert.equal(stickerFilename("!!!"), "qr-ubicacion.png");
  assert.doesNotMatch(stickerFilename("Pabellón"), fourDigitPng);
});

test("encodeLocationQr and locationQrPath produce deterministic square matrices and SVG paths", () => {
  const urlA = locationVisitUrl(
    "https://acceso.example",
    "00000000-0000-4000-8000-000000000001"
  );
  const urlB = locationVisitUrl(
    "https://acceso.example",
    "00000000-0000-4000-8000-000000000002"
  );

  const encoded = encodeLocationQr(urlA);
  assert.ok(encoded.size > 20);
  assert.equal(encoded.modules.length, encoded.size);
  assert.equal(encoded.modules[0]?.length, encoded.size);

  const pathA1 = locationQrPath(urlA);
  const pathA2 = locationQrPath(urlA);
  const pathB = locationQrPath(urlB);
  assert.equal(pathA1.size, encoded.size);
  assert.match(pathA1.d, svgModulePath);
  assert.equal(pathA1.d, pathA2.d);
  assert.notEqual(pathA1.d, pathB.d);
});

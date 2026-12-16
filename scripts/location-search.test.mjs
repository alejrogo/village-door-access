import assert from "node:assert/strict";
import { test } from "node:test";

import {
  parseLocationSearch,
  pickAdminLocationId,
  pickPublicLocationId,
} from "../src/lib/location-search.ts";

test("parseLocationSearch keeps only string location parameters", () => {
  assert.deepEqual(parseLocationSearch({ location: "loc-1" }), {
    location: "loc-1",
  });
  assert.deepEqual(parseLocationSearch({ location: 123 }), {
    location: undefined,
  });
  assert.deepEqual(parseLocationSearch({ location: ["loc-1"] }), {
    location: undefined,
  });
  assert.deepEqual(parseLocationSearch({}), { location: undefined });
});

test("a requested Location that is not on the tablet is not replaced by another door", () => {
  assert.equal(pickPublicLocationId(["a", "b"], "retired-or-unknown"), null);
});

test("no requested Location still opens the first door on the tablet", () => {
  assert.equal(pickPublicLocationId(["a", "b"], undefined), "a");
  assert.equal(pickPublicLocationId([], undefined), null);
});

test("a requested Location that is still on the tablet stays selected", () => {
  assert.equal(pickPublicLocationId(["a", "b"], "b"), "b");
});

const adminDoors = [
  { archived: false, id: "active-1" },
  { archived: false, id: "active-2" },
  { archived: true, id: "archived-1" },
];

test("Admin honors a requested archived Location instead of swapping to an active door", () => {
  assert.equal(pickAdminLocationId(adminDoors, "archived-1"), "archived-1");
});

test("Admin without a request still opens the first active door", () => {
  assert.equal(pickAdminLocationId(adminDoors, undefined), "active-1");
});

test("Admin with an unknown request still opens the first active door", () => {
  assert.equal(
    pickAdminLocationId(adminDoors, "retired-or-unknown"),
    "active-1"
  );
});

test("Admin falls back to the first archived Location when none are active, or null when empty", () => {
  assert.equal(
    pickAdminLocationId(
      [
        { archived: true, id: "archived-1" },
        { archived: true, id: "archived-2" },
      ],
      undefined
    ),
    "archived-1"
  );
  assert.equal(pickAdminLocationId([], undefined), null);
});

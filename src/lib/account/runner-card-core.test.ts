import assert from "node:assert/strict";
import { test } from "node:test";

import { pickLastClub } from "./runner-card-core";

test("last club is the newest year with a non-empty name", () => {
  assert.equal(
    pickLastClub([
      { year: 2023, name: "TJ Choceň" },
      { year: 2025, name: "  K.O.B. Choceň " },
      { year: 2026, name: "   " },
      { year: 2024, name: null },
    ]),
    "K.O.B. Choceň",
  );
});

test("no usable club yields null", () => {
  assert.equal(pickLastClub([]), null);
  assert.equal(pickLastClub([{ year: 2025, name: undefined }]), null);
});

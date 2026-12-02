import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { TestWriteBlockedError } from "./context";
import { testWriteBlockedPayload } from "./write-blocked";
import {
  isTestEndedError,
  TEST_ENDED_ERROR,
  TEST_ENDED_MESSAGE,
  testEndedPayload,
} from "./write-blocked-core";

const LIVE_WRITE_ROUTES = [
  "src/app/api/live/finish/route.ts",
  "src/app/api/live/splits/route.ts",
  "src/app/api/live/starter/route.ts",
  "src/app/api/live/prestarter/route.ts",
];

describe("test_ended payload", () => {
  it("sestaví 422 tělo s kódem a českou hláškou", () => {
    assert.deepEqual(testEndedPayload(), {
      error: TEST_ENDED_ERROR,
      message: TEST_ENDED_MESSAGE,
    });
    assert.equal(TEST_ENDED_ERROR, "test_ended");
    assert.match(TEST_ENDED_MESSAGE, /Testovací režim skončil/);
  });

  it("pozná tělo odpovědi test_ended a odmítne jiné tvary", () => {
    assert.equal(isTestEndedError({ error: "test_ended" }), true);
    assert.equal(isTestEndedError({ error: "test_ended", message: "x" }), true);
    assert.equal(isTestEndedError({ error: "race_day_only" }), false);
    assert.equal(isTestEndedError({ error: "invalid" }), false);
    assert.equal(isTestEndedError({ error: "server" }), false);
    assert.equal(isTestEndedError(null), false);
    assert.equal(isTestEndedError("test_ended"), false);
    assert.equal(isTestEndedError({}), false);
  });

  it("mapuje TestWriteBlockedError na test_ended a ostatní chyby nechá být", () => {
    const blocked = testWriteBlockedPayload(
      new TestWriteBlockedError("FinishBib.update: test skončil"),
    );
    assert.deepEqual(blocked, testEndedPayload());
    assert.equal(testWriteBlockedPayload(new Error("server down")), null);
    assert.equal(testWriteBlockedPayload("boom"), null);
    assert.equal(testWriteBlockedPayload(null), null);
  });
});

describe("terénní zápisy vrací 422 místo 500, když test skončil", () => {
  for (const path of LIVE_WRITE_ROUTES) {
    it(`${path} mapuje TestWriteBlockedError na 422`, () => {
      const source = readFileSync(path, "utf8");
      assert.match(
        source,
        /testWriteBlockedPayload/,
        `${path}: chybí mapování TestWriteBlockedError`,
      );
      assert.match(source, /status: 422/, `${path}: očekávaný 422`);
    });
  }
});

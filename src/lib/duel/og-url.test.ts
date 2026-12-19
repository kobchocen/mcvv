import assert from "node:assert/strict";
import test from "node:test";

import { duelOgImageUrl } from "./og-url";

test("duel OG image URL is absolute and uses the environment's public origin", () => {
  assert.equal(
    duelOgImageUrl("cs", "19460001", "19750001", { AUTH_ORIGIN: "https://dev.mcvv.org" }),
    "https://dev.mcvv.org/cs/bezec/19460001/souboj/19750001/opengraph-image",
  );
  assert.equal(
    duelOgImageUrl("en", "19540001", "20000010", { AUTH_ORIGIN: "https://mcvv.org/" }),
    "https://mcvv.org/en/bezec/19540001/souboj/20000010/opengraph-image",
  );
  assert.equal(
    duelOgImageUrl("cs", "19460001", "19750001", {}),
    "https://mcvv.org/cs/bezec/19460001/souboj/19750001/opengraph-image",
  );
});

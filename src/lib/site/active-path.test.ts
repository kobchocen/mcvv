import assert from "node:assert/strict";
import { test } from "node:test";

import { isActivePath } from "./active-path";

test("a page href is active on that page and its subpages", () => {
  assert.equal(isActivePath("/cs/statistiky", "/statistiky"), true);
  assert.equal(isActivePath("/en/statistiky/rekordy", "/statistiky"), true);
  assert.equal(isActivePath("/cs/statistikyx", "/statistiky"), false);
  assert.equal(isActivePath("/cs/results", "/statistiky"), false);
});

test("home is active only on the locale root; homepage anchors never", () => {
  assert.equal(isActivePath("/cs", "/"), true);
  assert.equal(isActivePath("/cs/program", "/"), false);
  assert.equal(isActivePath("/cs", "#about"), false);
  assert.equal(isActivePath("/cs", "#results"), false);
  assert.equal(isActivePath("/cs/statistiky", "#results"), false);
});

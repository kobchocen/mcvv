import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  testPreviewAllowed,
  testPreviewHref,
  testPreviewTitle,
  wantsTestPreview,
} from "./preview-core";

describe("testovací náhled (pure)", () => {
  it("zapíná ho jen ?test=1", () => {
    assert.equal(wantsTestPreview("1"), true);
    assert.equal(wantsTestPreview(["1", "0"]), true);
    for (const v of [undefined, null, "", "0", "true", "yes", ["0"]]) {
      assert.equal(wantsTestPreview(v), false, String(v));
    }
  });

  it("anonym, role bez Dne závodu ani mimo test náhled nemají", () => {
    const ok = { signedIn: true, raceDayAccess: true, testRunId: 4 };
    assert.equal(testPreviewAllowed(ok), true);
    assert.equal(testPreviewAllowed({ ...ok, signedIn: false }), false);
    assert.equal(testPreviewAllowed({ ...ok, raceDayAccess: false }), false);
    assert.equal(testPreviewAllowed({ ...ok, testRunId: null }), false);
    assert.equal(testPreviewAllowed({ ...ok, testRunId: undefined }), false);
  });

  it("odkaz zachová query i kotvu", () => {
    assert.equal(testPreviewHref("/vysledky/online"), "/vysledky/online?test=1");
    assert.equal(testPreviewHref("/vysledky/online?v=tymy"), "/vysledky/online?v=tymy&test=1");
    assert.equal(testPreviewHref("/results/9026#m40"), "/results/9026?test=1#m40");
    assert.equal(testPreviewHref("/x?test=0"), "/x?test=1");
  });

  it("titulek záložky nese TEST a stínový rok", () => {
    assert.equal(testPreviewTitle("Online výsledky"), "TEST 9026 · Online výsledky");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { finishOpAllowed, finishStationAccess, resolveFinishKind } from "./finish-access";

describe("finishStationAccess", () => {
  it("locks Cíl – stopky to the watch station", () => {
    assert.equal(finishStationAccess(["finish_watch"], true), "watch");
  });

  it("locks Cíl – čísla to the bibs station", () => {
    assert.equal(finishStationAccess(["finish_bibs"], true), "bibs");
  });

  it("keeps both stations for Měření and admin", () => {
    assert.equal(finishStationAccess(["timing_ops"], true), "both");
    assert.equal(finishStationAccess(["admin"], true), "both");
    assert.equal(finishStationAccess(["timing_ops", "finish_watch"], true), "both");
  });

  it("returns none without screens.finish", () => {
    assert.equal(finishStationAccess(["finish_watch"], false), "none");
    assert.equal(finishStationAccess(["starter"], false), "none");
  });
});

describe("resolveFinishKind", () => {
  it("ignores the URL when the role is locked", () => {
    assert.equal(resolveFinishKind("watch", "bibs"), "watch");
    assert.equal(resolveFinishKind("bibs", "watch"), "bibs");
  });

  it("honours the URL for Měření, otherwise leaves the switch unset", () => {
    assert.equal(resolveFinishKind("both", "bibs"), "bibs");
    assert.equal(resolveFinishKind("both", "watch"), "watch");
    assert.equal(resolveFinishKind("both", undefined), null);
    assert.equal(resolveFinishKind("none", "watch"), null);
  });
});

describe("finishOpAllowed", () => {
  it("rejects a punch from the bibs role and a bib from the watch role", () => {
    assert.equal(
      finishOpAllowed("watch", { kind: "punch", id: "aaaaaaaa", at: 1_700_000_000_000 }),
      true,
    );
    assert.equal(
      finishOpAllowed("watch", { kind: "bib", id: "aaaaaaaa", at: 1_700_000_000_000, bib: 12 }),
      false,
    );
    assert.equal(
      finishOpAllowed("bibs", { kind: "bib", id: "aaaaaaaa", at: 1_700_000_000_000, bib: 12 }),
      true,
    );
    assert.equal(
      finishOpAllowed("bibs", { kind: "punch", id: "aaaaaaaa", at: 1_700_000_000_000 }),
      false,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  finishDeletesForbidden,
  finishEditsForbidden,
  finishOpAllowed,
  finishStationAccess,
  resolveFinishKind,
} from "./finish-access";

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

describe("finishOpAllowed delete target", () => {
  const del = (target: string) =>
    ({ kind: "delete", id: "11111111-1111-4111-8111-111111111111", target }) as const;

  it("lets a locked role delete only its own station record, Měření and admin both", () => {
    assert.equal(finishOpAllowed("watch", del("p-1"), "punch"), true);
    assert.equal(finishOpAllowed("watch", del("b-1"), "bib"), false);
    assert.equal(finishOpAllowed("bibs", del("b-1"), "bib"), true);
    assert.equal(finishOpAllowed("bibs", del("p-1"), "punch"), false);
    assert.equal(finishOpAllowed("both", del("p-1"), "punch"), true);
    assert.equal(finishOpAllowed("both", del("b-1"), "bib"), true);
    assert.equal(finishOpAllowed("watch", del("gone"), "missing"), true);
    assert.equal(finishOpAllowed("watch", del("both"), "ambiguous"), false);
    assert.equal(finishOpAllowed("none", del("p-1"), "punch"), false);
  });

  it("flags a batch that deletes a record from the other station", () => {
    const punch = del("p-1");
    const bib = del("b-1");
    const targets = new Map<"p-1" | "b-1", "punch" | "bib">([
      ["p-1", "punch"],
      ["b-1", "bib"],
    ]);
    assert.equal(finishDeletesForbidden("watch", [punch], targets), false);
    assert.equal(finishDeletesForbidden("watch", [bib], targets), true);
    assert.equal(finishDeletesForbidden("watch", [punch, bib], targets), true);
    assert.equal(finishDeletesForbidden("bibs", [bib], targets), false);
    assert.equal(finishDeletesForbidden("bibs", [punch], targets), true);
    assert.equal(finishDeletesForbidden("both", [punch, bib], targets), false);
    assert.equal(finishDeletesForbidden("watch", [del("gone")], targets), false);
  });
});

describe("finishOpAllowed edit-bib", () => {
  const edit = (target = "b-1") =>
    ({ kind: "edit-bib", id: "11111111-1111-4111-8111-111111111111", target, bib: 44 }) as const;

  it("lets Čísla and Měření edit a bib, but not Cíl – stopky", () => {
    assert.equal(finishOpAllowed("bibs", edit(), "bib"), true);
    assert.equal(finishOpAllowed("both", edit(), "bib"), true);
    assert.equal(finishOpAllowed("watch", edit(), "bib"), false);
    assert.equal(finishOpAllowed("none", edit(), "bib"), false);
    assert.equal(finishOpAllowed("bibs", edit("p-1"), "punch"), false);
    assert.equal(finishOpAllowed("bibs", edit("gone"), "missing"), true);
  });

  it("flags a batch that edits a punch or comes from the watch role", () => {
    const bib = edit("b-1");
    const punch = edit("p-1");
    const targets = new Map<"p-1" | "b-1", "punch" | "bib">([
      ["p-1", "punch"],
      ["b-1", "bib"],
    ]);
    assert.equal(finishEditsForbidden("bibs", [bib], targets), false);
    assert.equal(finishEditsForbidden("bibs", [punch], targets), true);
    assert.equal(finishEditsForbidden("watch", [bib], targets), true);
    assert.equal(finishEditsForbidden("both", [bib], targets), false);
  });
});

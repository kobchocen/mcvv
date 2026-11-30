import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { defaultLevel, legacyAllows, v2Allows } from "@/lib/admin/permissions";
import { raceDayTiles } from "@/lib/admin/raceday-home";
import { safeNext } from "@/lib/auth/safe-next";

describe("Předstart (#376) a Doběh (#377) – oprávnění a odkazy", () => {
  it("v1: Předstart vidí admin a pořadatel (jako speaker), ne terénní role", () => {
    for (const role of ["admin", "organizer"] as const) {
      assert.equal(legacyAllows(role, "screens.predstart", "read"), true, role);
    }
    for (const role of ["starter", "prestarter", "splitmaker", "resultboard"] as const) {
      assert.equal(legacyAllows(role, "screens.predstart", "read"), false, role);
    }
  });

  it("v1: Doběh vidí admin a pořadatel (jako speaker); Resultboard zůstává jen u TV", () => {
    for (const role of ["admin", "organizer"] as const) {
      assert.equal(legacyAllows(role, "screens.dobeh", "read"), true, role);
    }
    for (const role of ["starter", "resultboard"] as const) {
      assert.equal(legacyAllows(role, "screens.dobeh", "read"), false, role);
    }
  });

  it("v2: výchozí matice – speaker, měření a hlavní rozhodčí čtou obě obrazovky", () => {
    for (const role of ["speaker", "timing_ops", "chief_referee"] as const) {
      assert.equal(defaultLevel(role, "screens.predstart"), "read", role);
      assert.equal(defaultLevel(role, "screens.dobeh"), "read", role);
    }
    assert.equal(defaultLevel("resultboard", "screens.dobeh"), "none");
    assert.equal(defaultLevel("course_chief", "screens.dobeh"), "none");
    assert.equal(v2Allows(["speaker"], "screens.dobeh", "read"), true);
  });

  it("dlaždice dne závodu a návrat po přihlášení", () => {
    const tiles = raceDayTiles((id, level) => legacyAllows("organizer", id, level));
    assert.ok(tiles.some((tile) => tile.href === "/predstart"));
    assert.ok(tiles.some((tile) => tile.href === "/dobeh"));
    const board = raceDayTiles((id, level) => legacyAllows("resultboard", id, level));
    assert.ok(!board.some((tile) => tile.href === "/dobeh" || tile.href === "/predstart"));
    assert.equal(safeNext("/predstart"), "/predstart");
    assert.equal(safeNext("/dobeh"), "/dobeh");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isSectionId, legacyAllows, v2Allows } from "@/lib/admin/permissions";
import { ADMIN_SECTIONS, navTree, visibleSectionsBy } from "@/lib/admin/sections";
import type { StaffRole } from "@/lib/auth/staff-roles";

import { finishStationAccess } from "./finish-access";
import {
  expandFinishPins,
  FINISH_NAV_IDS,
  finishStationHref,
  visibleFinishStations,
  withFinishStations,
} from "./finish-links";

const stations = (grants: StaffRole[]) =>
  visibleFinishStations(finishStationAccess(grants, v2Allows(grants, "screens.finish", "read")));

/** Stejné rozhodnutí jako layout administrace (v2). */
const navIds = (grants: StaffRole[]) =>
  visibleSectionsBy(
    withFinishStations(
      finishStationAccess(grants, v2Allows(grants, "screens.finish", "read")),
      (item) => (isSectionId(item.id) ? v2Allows(grants, item.id, "read") : false),
    ),
  ).flatMap((group) =>
    group.chapters.flatMap((chapter) => [chapter.id, ...(chapter.children ?? []).map((c) => c.id)]),
  );

describe("separate Cíl – stopky / Cíl – čísla links by role", () => {
  it("Cíl – stopky sees only the stopwatch, Cíl – čísla only the bibs, admin and Měření both", () => {
    assert.deepEqual(stations(["finish_watch"]), ["watch"]);
    assert.deepEqual(stations(["finish_bibs"]), ["bibs"]);
    assert.deepEqual(stations(["admin"]), ["watch", "bibs"]);
    assert.deepEqual(stations(["timing_ops"]), ["watch", "bibs"]);
    assert.deepEqual(stations(["finish_watch", "finish_bibs"]), ["watch", "bibs"]);
    assert.deepEqual(stations(["speaker"]), []);
    assert.deepEqual(stations(["splitmaker"]), []);
  });

  it("admin navigation shows each station only to its role", () => {
    const watch = FINISH_NAV_IDS.watch;
    const bibs = FINISH_NAV_IDS.bibs;
    assert.ok(navIds(["finish_watch"]).includes(watch));
    assert.ok(!navIds(["finish_watch"]).includes(bibs));
    assert.ok(navIds(["finish_bibs"]).includes(bibs));
    assert.ok(!navIds(["finish_bibs"]).includes(watch));
    for (const grants of [["admin"], ["timing_ops"]] as StaffRole[][]) {
      assert.ok(navIds(grants).includes(watch), grants.join());
      assert.ok(navIds(grants).includes(bibs), grants.join());
    }
    assert.ok(!navIds(["splitmaker"]).includes(watch));
    assert.ok(!navIds(["speaker"]).includes(bibs));
  });

  it("no shared „Cíl“ link is left: every /cil item opens one station", () => {
    const items = ADMIN_SECTIONS.flatMap((group) =>
      group.chapters.flatMap((chapter) => chapter.children ?? []),
    ).filter((item) => item.href === "/cil");
    assert.deepEqual(
      items.map((item) => [item.id, item.query?.kind, item.finishStation]),
      [
        [FINISH_NAV_IDS.watch, "watch", "watch"],
        [FINISH_NAV_IDS.bibs, "bibs", "bibs"],
      ],
    );
    const tree = navTree(
      visibleSectionsBy(() => true),
      (key) => key,
    );
    const links = tree
      .flatMap((group) => group.chapters.flatMap((chapter) => chapter.children ?? []))
      .filter((item) => item.href === "/cil");
    assert.deepEqual(
      links.map((item) => [item.label, item.query]),
      [
        ["finishWatch", { kind: "watch" }],
        ["finishBibs", { kind: "bibs" }],
      ],
    );
    assert.deepEqual(finishStationHref("bibs"), { pathname: "/cil", query: { kind: "bibs" } });
  });

  it("legacy roles (permissions v2 off) keep the stations behind Den závodu", () => {
    assert.equal(legacyAllows("timing", "screens.finish", "read"), true);
    assert.deepEqual(visibleFinishStations(finishStationAccess([], true)), ["watch", "bibs"]);
  });

  it("old shared pin is replaced by the stations the account may open", () => {
    assert.deepEqual(expandFinishPins(["messages", "screens.finish"], "both"), [
      "messages",
      FINISH_NAV_IDS.watch,
      FINISH_NAV_IDS.bibs,
    ]);
    assert.deepEqual(expandFinishPins(["screens.finish"], "bibs"), [FINISH_NAV_IDS.bibs]);
    assert.deepEqual(expandFinishPins([FINISH_NAV_IDS.watch, "screens.finish"], "watch"), [
      FINISH_NAV_IDS.watch,
    ]);
    assert.deepEqual(expandFinishPins([FINISH_NAV_IDS.bibs], "watch"), []);
    assert.deepEqual(expandFinishPins(["screens.finish"], "none"), []);
  });
});

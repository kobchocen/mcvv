import assert from "node:assert/strict";
import { test } from "node:test";

import { legacyAllows, v2Allows, type AccessLevel, type SectionId } from "./permissions";
import { raceDayStartListAllowed, raceDayTiles } from "./raceday-home";
import type { UserRole } from "@/lib/auth/roles";
import type { StaffRole } from "@/lib/auth/staff-roles";

const legacy = (role: UserRole) => (id: SectionId, level: AccessLevel) =>
  legacyAllows(role, id, level);
const v2 = (grants: StaffRole[]) => (id: SectionId, level: AccessLevel) =>
  v2Allows(grants, id, level);
const hrefs = (allows: (id: SectionId, level: AccessLevel) => boolean) =>
  raceDayTiles(allows).map((tile) => tile.href);

test("v2 off: splitmaker gets the split entry tile, other race-day roles their screens", () => {
  assert.deepEqual(hrefs(legacy("splitmaker")), ["/mezicasy", "/admin/den-zavodu/startovka"]);
  assert.deepEqual(hrefs(legacy("starter")), ["/start"]);
  assert.deepEqual(hrefs(legacy("race_office")), ["/kancelar"]);
  assert.ok(hrefs(legacy("timing")).includes("/admin/den-zavodu"));
});

test("v2 on: splitmaker grant gets the split entry tile", () => {
  assert.ok(hrefs(v2(["splitmaker"])).includes("/mezicasy"));
});

test("a role with screens but no own tile gets the screens hub, never an empty page", () => {
  const screensOnly = (id: SectionId) => id === "screens" || id === "screens.speaker";
  assert.deepEqual(hrefs(screensOnly), ["/admin/obrazovky"]);
  assert.ok(hrefs(v2(["speaker"])).length > 0);
  assert.deepEqual(
    hrefs(() => false),
    [],
  );
});

test("read-only start list: Mezičasy and Cíl (čísla) get the tile, no write rights added", () => {
  for (const role of ["splitmaker", "finish_bibs", "finish_watch", "course_chief"] as StaffRole[]) {
    const allows = v2([role]);
    assert.ok(hrefs(allows).includes("/admin/den-zavodu/startovka") || role === "course_chief");
    assert.ok(raceDayStartListAllowed(allows), role);
    assert.equal(allows("startlist.list", "write"), false, `${role}: startovka jen ke čtení`);
    assert.equal(allows("startlist.print", "write"), false, `${role}: tisk startovky ne`);
  }
  assert.ok(hrefs(legacy("splitmaker")).includes("/admin/den-zavodu/startovka"));
  assert.equal(
    raceDayStartListAllowed(() => false),
    false,
  );
  assert.equal(raceDayStartListAllowed(v2(["content"])), false);
});

const tileIds = (
  allows: (id: SectionId, level: AccessLevel) => boolean,
  grants: StaffRole[] = [],
  testRunning = false,
) =>
  raceDayTiles(allows, { grants, testRunning }).map(
    (tile) =>
      `${tile.key}${tile.tv ? `:${tile.tv}` : ""}${tile.query ? `?${new URLSearchParams(tile.query)}` : ""}`,
  );

test("finish tiles by role: Cíl – stopky / Cíl – čísla separately, Měření both", () => {
  const watch = tileIds(v2(["finish_watch"]), ["finish_watch"]);
  assert.ok(watch.includes("navFinishWatch?kind=watch"));
  assert.ok(!watch.some((id) => id.startsWith("navFinishBibs")));
  const bibs = tileIds(v2(["finish_bibs"]), ["finish_bibs"]);
  assert.ok(bibs.includes("navFinishBibs?kind=bibs"));
  assert.ok(!bibs.some((id) => id.startsWith("navFinishWatch")));
  const timing = tileIds(v2(["timing_ops"]), ["timing_ops"]);
  assert.ok(timing.includes("navFinishWatch?kind=watch"));
  assert.ok(timing.includes("navFinishBibs?kind=bibs"));
  assert.ok(!tileIds(v2(["splitmaker"]), ["splitmaker"]).some((id) => id.startsWith("navFinish")));
});

test("Resultboard role opens the admin home with TV 1–4 and, during a test, the test preview", () => {
  for (const allows of [v2(["resultboard"]), legacy("resultboard")]) {
    assert.equal(allows("overview", "read"), true);
    assert.deepEqual(tileIds(allows, ["resultboard"]), [
      "navResultboardTv:1",
      "navResultboardTv:2",
      "navResultboardTv:3",
      "navResultboardTv:4",
    ]);
    assert.deepEqual(tileIds(allows, ["resultboard"], true).slice(-1), [
      "navResultboardTest:1?test=1",
    ]);
  }
  // žádná další práva
  const allows = v2(["resultboard"]);
  for (const id of [
    "messages",
    "raceControl.overview",
    "screens",
    "screens.speaker",
    "screens.finish",
    "startlist.list",
    "raceOffice.cash",
  ] as SectionId[]) {
    assert.equal(allows(id, "read"), false, id);
  }
  assert.equal(allows("screens.resultboard", "write"), false);
});

test("Speaker keeps Den závodu and gets the resultboard tiles too", () => {
  const ids = tileIds(v2(["speaker"]), ["speaker"], true);
  assert.equal(ids[0], "navRaceDay");
  assert.ok(ids.includes("navResultboardTv:4"));
  assert.ok(ids.includes("navResultboardTest:1?test=1"));
  assert.equal(v2(["speaker"])("screens.finish", "read"), false);
});

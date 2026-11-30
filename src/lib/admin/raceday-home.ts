/**
 * Dlaždice rozcestníku `/admin` pro účty bez plné administrace (čistá funkce).
 * `allows` je `can()` aktuálního účtu: při vypnutém `permissions.v2` dnešní predikáty rolí
 * (canAccessRaceDay / canAccessSplits / canAccessStarter / canAccessPrestarter / canUseCashDesk),
 * jinak engine.
 */
import type { AccessLevel, SectionId } from "@/lib/admin/permissions";
import type { StaffRole } from "@/lib/auth/staff-roles";
import { finishStationAccess } from "@/lib/live/finish-access";
import { visibleFinishStations } from "@/lib/live/finish-links";
import { RESULTBOARD_MAX_MONITORS } from "@/lib/live/resultboard-core";
import { TEST_PREVIEW_PARAM, TEST_PREVIEW_VALUE } from "@/lib/testmode/preview-core";

export type RaceDayHref =
  | "/admin/den-zavodu"
  | "/admin/den-zavodu/startovka"
  | "/admin/obrazovky"
  | "/mezicasy"
  | "/cil"
  | "/resultboard/[tv]"
  | "/start"
  | "/predstarter"
  | "/predstart"
  | "/dobeh"
  | "/kancelar";
export type RaceDayTileKey =
  | "navRaceDay"
  | "navStartListRead"
  | "navScreens"
  | "navSplitEntry"
  | "navFinishWatch"
  | "navFinishBibs"
  | "navResultboardTv"
  | "navResultboardTest"
  | "navStarter"
  | "navPrestarter"
  | "navPredstart"
  | "navDobeh"
  | "navCashDesk";

export type RaceDayTile = {
  href: RaceDayHref;
  key: RaceDayTileKey;
  /** `/cil?kind=…` (stanice v cíli), `/resultboard/1?test=1` (náhled testu). */
  query?: Record<string, string>;
  /** Číslo TV u `/resultboard/[tv]`. */
  tv?: number;
};

export type RaceDayTileOptions = {
  /** Role účtu – rozhodují o stanicích v cíli (`finishStationAccess`). */
  grants?: readonly StaffRole[];
  /** Běží test (B+): dlaždice náhledu resultboardu s daty testu. */
  testRunning?: boolean;
};

type Allows = (id: SectionId, level: AccessLevel) => boolean;

/**
 * Startovka jen pro čtení (`/admin/den-zavodu/startovka`): role Mezičasy a Cíl (čísla) – aby
 * věděly, koho zapisovat – a kdo startovku smí číst. Nepřidává žádné právo k zápisu.
 */
export function raceDayStartListAllowed(allows: Allows): boolean {
  return (
    allows("screens.splits", "read") ||
    allows("screens.finish", "read") ||
    allows("startlist.list", "read")
  );
}

/**
 * `grants` rozhodují o stanicích v cíli: Cíl – stopky vidí jen stopky, Cíl – čísla jen čísla,
 * Měření a admin obojí (`finishStationAccess`). Resultboard (role Resultboard i Speaker)
 * má dlaždici na každou TV a za běžícího testu i náhled testu – žádné další právo nepřidává.
 */
export function raceDayTiles(allows: Allows, options: RaceDayTileOptions = {}): RaceDayTile[] {
  const tiles: RaceDayTile[] = [];
  if (allows("raceControl.overview", "read"))
    tiles.push({ href: "/admin/den-zavodu", key: "navRaceDay" });
  if (allows("screens.splits", "read")) tiles.push({ href: "/mezicasy", key: "navSplitEntry" });
  for (const station of visibleFinishStations(
    finishStationAccess(options.grants ?? [], allows("screens.finish", "read")),
  )) {
    tiles.push({
      href: "/cil",
      key: station === "watch" ? "navFinishWatch" : "navFinishBibs",
      query: { kind: station },
    });
  }
  if (allows("screens.splits", "read") || allows("screens.finish", "read")) {
    tiles.push({ href: "/admin/den-zavodu/startovka", key: "navStartListRead" });
  }
  if (allows("screens.starter", "read")) tiles.push({ href: "/start", key: "navStarter" });
  if (allows("screens.prestarter", "read")) {
    tiles.push({ href: "/predstarter", key: "navPrestarter" });
  }
  if (allows("screens.predstart", "read")) tiles.push({ href: "/predstart", key: "navPredstart" });
  if (allows("raceOffice.cash", "read")) tiles.push({ href: "/kancelar", key: "navCashDesk" });
  if (allows("screens.resultboard", "read")) {
    for (let tv = 1; tv <= RESULTBOARD_MAX_MONITORS; tv += 1) {
      tiles.push({ href: "/resultboard/[tv]", key: "navResultboardTv", tv });
    }
    if (options.testRunning) {
      tiles.push({
        href: "/resultboard/[tv]",
        key: "navResultboardTest",
        tv: 1,
        query: { [TEST_PREVIEW_PARAM]: TEST_PREVIEW_VALUE },
      });
    }
  }
  if (allows("screens.dobeh", "read")) tiles.push({ href: "/dobeh", key: "navDobeh" });
  // Jiné obrazovky (speaker …) bez vlastní dlaždice: aspoň rozcestník obrazovek,
  // aby stránka nikdy nezůstala prázdná.
  if (!tiles.length && allows("screens", "read"))
    tiles.push({ href: "/admin/obrazovky", key: "navScreens" });
  return tiles;
}

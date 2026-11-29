/**
 * Samostatné odkazy na stanice v cíli (Pavel 29. 11.): „Cíl – stopky“ a „Cíl – čísla“
 * místo jednoho společného „Cíl“. Kdo vidí který odkaz, určuje `finishStationAccess`
 * (role Cíl – stopky jen stopky, Cíl – čísla jen čísla, Měření a admin obojí).
 * Čisté funkce, sdílí je navigace administrace, rozcestník Den závodu a dlaždice.
 */
import type { FinishStationAccess } from "@/lib/live/finish-access";
import type { StationKind } from "@/lib/live/finish-queue-core";

/** Id položek navigace (nejsou to sekce oprávnění – přístup řídí `screens.finish`). */
export const FINISH_NAV_IDS = {
  watch: "screens.finish.watch",
  bibs: "screens.finish.bibs",
} as const satisfies Record<StationKind, string>;

export type FinishNavId = (typeof FINISH_NAV_IDS)[StationKind];

/** Dřívější společná položka (výchozí připnutí rolí Cíl, uložené připnutí). */
export const LEGACY_FINISH_PIN = "screens.finish";

const ORDER: readonly StationKind[] = ["watch", "bibs"];

export function finishNavStation(id: string): StationKind | null {
  if (id === FINISH_NAV_IDS.watch) return "watch";
  if (id === FINISH_NAV_IDS.bibs) return "bibs";
  return null;
}

export function isFinishNavId(id: string): id is FinishNavId {
  return finishNavStation(id) !== null;
}

/** Smí účet otevřít danou stanici? */
export function finishStationVisible(access: FinishStationAccess, station: StationKind): boolean {
  return access === "both" || access === station;
}

/** Stanice, na které účet vidí odkaz (pořadí: stopky, čísla). */
export function visibleFinishStations(access: FinishStationAccess): StationKind[] {
  return ORDER.filter((station) => finishStationVisible(access, station));
}

export type FinishStationHref = { pathname: "/cil"; query: { kind: StationKind } };

export function finishStationHref(station: StationKind): FinishStationHref {
  return { pathname: "/cil", query: { kind: station } };
}

/**
 * Připnutí: starou společnou položku `screens.finish` nahradí odkazy na stanice, které účet
 * vidí; nevidí-li žádnou, položka zmizí. Bez duplicit, pořadí zůstává.
 */
export function expandFinishPins(ids: readonly string[], access: FinishStationAccess): string[] {
  const out: string[] = [];
  const push = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const id of ids) {
    if (id === LEGACY_FINISH_PIN) {
      for (const station of visibleFinishStations(access)) push(FINISH_NAV_IDS[station]);
      continue;
    }
    const station = finishNavStation(id);
    if (station && !finishStationVisible(access, station)) continue;
    push(id);
  }
  return out;
}

/**
 * „Smí číst“ pro navigaci: položky stanic v cíli podle `finishStationAccess`, ostatní podle
 * předaného pravidla (engine oprávnění / role). Sdílí layout administrace a testy.
 */
export function withFinishStations<T extends { finishStation?: StationKind }>(
  access: FinishStationAccess,
  canRead: (item: T) => boolean,
): (item: T) => boolean {
  return (item) =>
    item.finishStation ? finishStationVisible(access, item.finishStation) : canRead(item);
}

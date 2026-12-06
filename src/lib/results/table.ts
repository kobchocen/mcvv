import {
  DEFAULT_PUBLIC_SPLITS_MAX,
  DEFAULT_STATIONS,
  PUBLIC_OUTPUT_SLOTS,
  publicStations,
  type Station,
} from "@/lib/live/stations";
import { formatRaceTime } from "@/lib/utils";

/** Legacy (OBD) split ids: "1" = first split (1,3 km), "3" = second split (2,7 km). */
export const SPLIT_IDS = ["1", "3"] as const;

/**
 * First edition whose public splits come from the race-day stations (`live_stations`, #316);
 * earlier editions always have the two legacy splits.
 */
export const STATION_SPLITS_FROM_YEAR = 2026;
/** Most split columns the results tables show (same as the live outputs). */
export const MAX_RESULT_SPLITS = PUBLIC_OUTPUT_SLOTS;

/**
 * One split column of the archive for an edition. `label` is the station name (null for the
 * legacy "Mezičas 1/2" columns, which keep their translated headers), `position` the course
 * position in hundreds of metres (13 = 1,3 km) or null.
 */
export type SplitDef = { code: string; label: string | null; position: number | null };

export type SplitStationConfig = { stations: readonly Station[]; max: number };

const LEGACY_DEFS: readonly SplitDef[] = SPLIT_IDS.map((code) => ({
  code,
  label: null,
  position: null,
}));

/**
 * Public split columns of an edition, in course order (at most 3). Up to 2025 the legacy
 * codes "1" and "3"; from 2026 the stations marked public (position order, capped by the
 * public maximum), named and positioned as on the live results. Without a station
 * config the default stations are used.
 */
export function publicSplitDefsForYear(year: number, config?: SplitStationConfig): SplitDef[] {
  if (year < STATION_SPLITS_FROM_YEAR) return LEGACY_DEFS.map((def) => ({ ...def }));
  const stations = config?.stations ?? DEFAULT_STATIONS;
  const max = Math.min(config?.max ?? DEFAULT_PUBLIC_SPLITS_MAX, MAX_RESULT_SPLITS);
  return publicStations(stations, max).map((s) => ({
    code: s.code,
    label: s.label,
    position: s.position ?? null,
  }));
}

/** Columns that have at least one time in the edition (a column nobody has is dropped). */
export function visibleSplitDefs(
  defs: readonly SplitDef[],
  codesWithData: ReadonlySet<string>,
): SplitDef[] {
  return defs.filter((def) => codesWithData.has(def.code));
}

/** Times of one runner in the order of `defs` (null = no time). */
export function pickSplitTimes(
  splits: ReadonlyArray<{ split: string; time: number }>,
  defs: readonly SplitDef[],
): (number | null)[] {
  return defs.map((def) => splits.find((s) => s.split === def.code)?.time ?? null);
}

/** Header/short label and distance of one rendered split column. */
export type SplitColumn = { header: string; short: string; km: string | null };

/**
 * Mobile 3rd line for any number of columns, e.g. "2.kop 2:33 · Forman 7:30". Name and time are
 * joined by a no-break space so a narrow screen wraps between the splits, not inside one.
 */
export function splitTimesLine(
  times: ReadonlyArray<number | null | undefined>,
  columns: readonly SplitColumn[],
): string {
  return columns
    .map((col, i) =>
      times[i] != null ? `${col.short}\u00A0${formatRaceTime(times[i] as number)}` : null,
    )
    .filter(Boolean)
    .join(" · ");
}

export type SplitTimes = { split1: number | null; split2: number | null };

export function pickSplits(splits: ReadonlyArray<{ split: string; time: number }>): SplitTimes {
  return {
    split1: splits.find((s) => s.split === SPLIT_IDS[0])?.time ?? null,
    split2: splits.find((s) => s.split === SPLIT_IDS[1])?.time ?? null,
  };
}

/** Mobile 3rd line, e.g. "M1 12:34 · M2 25:01"; empty when the runner has no splits. */
export function splitsLine(splits: SplitTimes, labels: { split1: string; split2: string }): string {
  return [
    splits.split1 != null ? `${labels.split1} ${formatRaceTime(splits.split1)}` : null,
    splits.split2 != null ? `${labels.split2} ${formatRaceTime(splits.split2)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Mobile 2nd line: "Klub" or, in the overall view, "Klub · M40 (3.)". */
export function detailLine(club: string, category?: string | null): string {
  return category ? `${club} · ${category}` : club;
}

/** The splits toggle only makes sense for years that have split data. */
export function yearHasSplits(splitCount: number): boolean {
  return splitCount > 0;
}

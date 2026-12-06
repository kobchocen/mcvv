import { prisma } from "@/lib/db/client";
import {
  LIVE_PUBLIC_SPLITS_MAX_KEY,
  LIVE_STATIONS_KEY,
  parsePublicMax,
  parseStations,
} from "@/lib/live/stations";

import { publicSplitDefsForYear, STATION_SPLITS_FROM_YEAR, type SplitDef } from "./table";

/** Optional per-edition snapshot of the stations, e.g. `live_stations_2027` (same format). */
export const yearStationsKey = (year: number) => `${LIVE_STATIONS_KEY}_${year}`;
export const yearPublicMaxKey = (year: number) => `${LIVE_PUBLIC_SPLITS_MAX_KEY}_${year}`;

/**
 * Public split columns of an edition for the results archive. Up to 2025 the legacy codes
 * (no DB read). From 2026 the per-edition snapshot (`live_stations_<year>`, `live_public_splits_max_<year>`)
 * when it exists, otherwise the global race-day settings, so the edition shows the splits that
 * were public on the live results.
 */
export async function loadSplitDefsForYear(year: number): Promise<SplitDef[]> {
  if (year < STATION_SPLITS_FROM_YEAR) return publicSplitDefsForYear(year);
  const rows = await prisma.setting.findMany({
    where: {
      key: {
        in: [
          yearStationsKey(year),
          yearPublicMaxKey(year),
          LIVE_STATIONS_KEY,
          LIVE_PUBLIC_SPLITS_MAX_KEY,
        ],
      },
    },
    select: { key: true, text: true },
  });
  const text = new Map(rows.map((row) => [row.key, row.text]));
  const stationsRaw = text.get(yearStationsKey(year)) ?? text.get(LIVE_STATIONS_KEY);
  const maxRaw = text.get(yearPublicMaxKey(year)) ?? text.get(LIVE_PUBLIC_SPLITS_MAX_KEY);
  return publicSplitDefsForYear(year, {
    stations: parseStations(stationsRaw),
    max: parsePublicMax(maxRaw),
  });
}

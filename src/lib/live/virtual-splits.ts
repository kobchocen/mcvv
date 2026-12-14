import { prisma } from "@/lib/db/client";

import { getStations } from "./race-context";
import type { Station } from "./stations";
import { pointRatios, type PointRatio, type SplitRow } from "./virtual-splits-core";

/**
 * Historické poměry mezičas/cíl pro virtuální mezičasy. Data všech ročníků se načítají jen
 * když se změní (otisk: počet řádků, součet časů, poslední zápis, nastavení stanovišť),
 * jinak se vrací cache – live snímek každých 5 s nedělá těžký dotaz.
 */
let cache: { stamp: string; rows: SplitRow[]; stations: Station[] } | null = null;

async function loadHistory(): Promise<{ rows: SplitRow[]; stations: Station[] }> {
  const [agg, stations] = await Promise.all([
    prisma.split.aggregate({
      _count: { _all: true },
      _sum: { time: true },
      _max: { created: true },
    }),
    getStations(),
  ]);
  const stamp = [
    agg._count._all,
    agg._sum.time ?? 0,
    agg._max.created?.getTime() ?? 0,
    JSON.stringify(stations),
  ].join("|");
  if (cache && cache.stamp === stamp) return cache;
  const rows = await prisma.split.findMany({
    select: { year: true, bib: true, split: true, time: true },
  });
  cache = { stamp, rows, stations };
  return cache;
}

/** Poměry pro veřejné body aktuálního ročníku (v pořadí M1, M2, M3). Chyba DB → prázdné. */
export async function loadPointRatios(
  points: readonly Station[],
  currentYear: number,
): Promise<(PointRatio | null)[]> {
  try {
    const { rows, stations } = await loadHistory();
    return pointRatios(rows, points, stations, currentYear);
  } catch {
    return points.map(() => null);
  }
}

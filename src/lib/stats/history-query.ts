import { unstable_cache } from "next/cache";

import { getClubResolver } from "@/lib/clubs/queries";
import { prisma } from "@/lib/db/client";
import { runnerNameFor } from "@/lib/format/runner-name";

import {
  buildHistoryDataset,
  historyAge,
  historyRunnerName,
  type HistoryDataset,
  type HistoryRow,
} from "./history-core";
import { STATS_CACHE_TAG } from "./overview-query";

/**
 * Všechny výsledky všech ročníků pro stránku Historické výsledky (~8 tisíc řádků, jeden průchod
 * DB). Cache na hodinu se značkou „stats“ (stejně jako přehled statistik, revaliduje ji import
 * výsledků i sloučení klubů). Filtry, řazení a stránkování se počítají v paměti až nad ní.
 */
export const getHistoryDataset = unstable_cache(
  async (): Promise<HistoryDataset> => {
    const [results, categories, clubs] = await Promise.all([
      // Jméno platné v daném ročníku je uložené přímo u výsledku (mcvv_time.bezec_name);
      // proto se nenačítá přes loadAllResults, které pro statistiky vrací aktuální jméno.
      prisma.result.findMany({
        select: {
          year: true,
          time: true,
          runnerId: true,
          runnerName: true,
          categoryId: true,
          clubId: true,
          clubName: true,
          club: { select: { name: true } },
          runner: { select: { name: true } },
        },
      }),
      prisma.category.findMany({ select: { id: true, name: true } }),
      getClubResolver(),
    ]);
    const categoryName = new Map(categories.map((category) => [category.id, category.name.trim()]));
    const categoryOf = new Map(
      results.map((row) => [`${row.year}:${row.runnerId}`, categoryName.get(row.categoryId) ?? ""]),
    );
    const rows: HistoryRow[] = results.map((row) => ({
      year: row.year,
      time: row.time,
      runnerId: row.runnerId,
      name: historyRunnerName(row.runnerName, row.runner?.name),
      currentName: runnerNameFor("stats", row.runnerName, row.runner?.name),
      club: clubs.display(row.clubId, row.year, row.club?.name || row.clubName),
      clubSlug: clubs.resolve(row.clubId, row.year, row.club?.name || row.clubName)?.slug ?? null,
      category: categoryOf.get(`${row.year}:${row.runnerId}`) ?? "",
      age: historyAge(row.runnerId, row.year),
    }));
    return buildHistoryDataset(rows);
  },
  ["stats-history-v2"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

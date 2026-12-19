import { unstable_cache } from "next/cache";

import { getClubResolver } from "@/lib/clubs/queries";
import { prisma } from "@/lib/db/client";

import {
  buildHistoryDataset,
  historyAge,
  type HistoryDataset,
  type HistoryRow,
} from "./history-core";
import { STATS_CACHE_TAG } from "./overview-query";
import { loadAllResults } from "./queries";

/**
 * Všechny výsledky všech ročníků pro stránku Historické výsledky (~8 tisíc řádků, jeden průchod
 * DB). Cache na hodinu se značkou „stats“ (stejně jako přehled statistik, revaliduje ji import
 * výsledků i sloučení klubů). Filtry, řazení a stránkování se počítají v paměti až nad ní.
 */
export const getHistoryDataset = unstable_cache(
  async (): Promise<HistoryDataset> => {
    const [results, categoryRows, categories, clubs] = await Promise.all([
      loadAllResults(),
      prisma.result.findMany({ select: { year: true, runnerId: true, categoryId: true } }),
      prisma.category.findMany({ select: { id: true, name: true } }),
      getClubResolver(),
    ]);
    const categoryName = new Map(categories.map((category) => [category.id, category.name.trim()]));
    const categoryOf = new Map(
      categoryRows.map((row) => [
        `${row.year}:${row.runnerId}`,
        categoryName.get(row.categoryId) ?? "",
      ]),
    );
    const rows: HistoryRow[] = results.map((row) => ({
      year: row.year,
      time: row.time,
      runnerId: row.runnerId,
      name: row.runnerName || "—",
      club: clubs.display(row.clubId, row.year, row.clubName),
      clubSlug: clubs.resolve(row.clubId, row.year, row.clubName)?.slug ?? null,
      category: categoryOf.get(`${row.year}:${row.runnerId}`) ?? "",
      age: historyAge(row.runnerId, row.year),
    }));
    return buildHistoryDataset(rows);
  },
  ["stats-history-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

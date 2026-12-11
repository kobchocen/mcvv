import { unstable_cache } from "next/cache";
import { cache } from "react";

import { createClubResolver } from "@/lib/clubs";
import { getClubIndex } from "@/lib/clubs/cached";
import { prisma } from "@/lib/db/client";
import { displayRunnerName } from "@/lib/format/runner-name";
import { loadDnfRows } from "@/lib/results/dnf";
import { runnerProfileDb } from "@/lib/runner/cached";
import { STATS_CACHE_TAG } from "@/lib/stats/overview-query";

import { computeDuelRankIndex, type DuelRankIndex, type DuelSideInput } from "./core";

/**
 * Místa všech výsledků v rámci pohlaví a kategorie. Mění se jen s výsledky (import, sloučení
 * klubů, oprava ID běžce), které revalidují tag „stats“; hodina je pojistka jako u profilu.
 */
export const getDuelRankIndex = unstable_cache(
  async (): Promise<DuelRankIndex> =>
    computeDuelRankIndex(
      await runnerProfileDb(() =>
        prisma.result.findMany({
          select: { runnerId: true, year: true, categoryId: true, time: true },
        }),
      ),
    ),
  ["duel-rank-index-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

/** Běžec souboje: null, když neexistuje nebo nemá žádný výsledek. */
export const loadDuelSide = cache(async (id: string): Promise<DuelSideInput | null> => {
  const [runner, results] = await Promise.all([
    runnerProfileDb(() => prisma.runner.findUnique({ where: { id }, select: { name: true } })),
    runnerProfileDb(() =>
      prisma.result.findMany({
        where: { runnerId: id },
        orderBy: { year: "desc" },
        include: {
          category: { select: { name: true } },
          club: { select: { name: true } },
        },
      }),
    ),
  ]);
  if (!runner || results.length === 0) return null;

  const [dnfRows, clubIndex] = await Promise.all([
    runnerProfileDb(() => loadDnfRows({ runnerId: id })),
    getClubIndex(),
  ]);
  const dnfCategories = dnfRows.length
    ? await runnerProfileDb(() =>
        prisma.category.findMany({
          where: { id: { in: [...new Set(dnfRows.map((row) => row.categoryId))] } },
          select: { id: true, name: true },
        }),
      )
    : [];
  const dnfCategoryName = new Map(dnfCategories.map((row) => [row.id, row.name]));
  const clubs = createClubResolver(clubIndex);

  // Jméno jako na profilu: aktuální, případně s dřívějším (např. za svobodna).
  const formerName = [...results]
    .reverse()
    .find(
      (row) => row.runnerName && displayRunnerName(row.runnerName, runner.name) !== row.runnerName,
    )?.runnerName;
  const name = displayRunnerName(formerName ?? results[0]?.runnerName, runner.name) || id;

  return {
    id,
    name,
    results: results.map((row) => {
      const written = row.club?.name || row.clubName;
      const club = clubs.resolve(row.clubId, row.year, written);
      return {
        year: row.year,
        time: row.time,
        categoryId: row.categoryId,
        categoryName: row.category.name,
        clubKey: club?.mainId ?? "",
        clubName: clubs.display(row.clubId, row.year, written),
        clubSlug: club?.slug ?? null,
      };
    }),
    dnf: dnfRows.map((row) => ({
      year: row.year,
      categoryName: dnfCategoryName.get(row.categoryId) ?? row.categoryId,
    })),
  };
});

/** Kdo z dvojice má portrét (stejně jako profil: webový obrázek s daty). */
export async function loadDuelPortraits(ids: readonly string[]): Promise<Set<string>> {
  const rows = await runnerProfileDb(() =>
    prisma.webImage.findMany({
      where: { runnerId: { in: [...ids] }, image: { not: null } },
      select: { runnerId: true },
    }),
  );
  return new Set(rows.flatMap((row) => (row.runnerId ? [row.runnerId] : [])));
}

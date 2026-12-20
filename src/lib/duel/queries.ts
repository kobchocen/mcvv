import { unstable_cache } from "next/cache";
import { cache } from "react";

import { createClubResolver } from "@/lib/clubs";
import { getClubIndex } from "@/lib/clubs/cached";
import { prisma } from "@/lib/db/client";
import { givenNameFirst, runnerNameFor } from "@/lib/format/runner-name";
import { PHOTOS_CACHE_TAG } from "@/lib/photos/queries";
import { PORTRAIT_WEBIMAGE_TYPE_ID, portraitVersionOf } from "@/lib/portraits/core";
import { loadDnfRows } from "@/lib/results/dnf";
import { runnerProfileDb } from "@/lib/runner/cached";
import { STATS_CACHE_TAG } from "@/lib/stats/overview-query";
import { getRecordSettersByYear } from "@/lib/stats/record-setters";

import {
  canonicalDuelPair,
  computeDuel,
  computeDuelRankIndex,
  isDuelRunnerId,
  swapDuel,
  type Duel,
  type DuelRankIndex,
  type DuelSideInput,
} from "./core";
import { recordCounts, type RivalRow } from "./extras";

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

const getCachedDuelSide = unstable_cache(
  async (id: string): Promise<DuelSideInput | null> => {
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

    // Souboj zobrazuje jen aktuální jméno, bez dřívějšího příjmení v závorce,
    // a to jako "Jméno Příjmení" (profil a výsledky zůstávají "Příjmení Jméno").
    const name = givenNameFirst(runnerNameFor("stats", results[0]?.runnerName, runner.name)) || id;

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
  },
  ["duel-side-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

/** Běžec souboje: null, když neexistuje nebo nemá žádný výsledek (cache s tagem „stats“). */
export const loadDuelSide = cache((id: string): Promise<DuelSideInput | null> => {
  return getCachedDuelSide(id);
});

/** Kdo z dvojice má portrét (webimages typ_id = 2) a případnou verzi pro cache-busting. */
export async function loadDuelPortraits(
  ids: readonly string[],
): Promise<Map<string, string | null>> {
  const [rows, metas] = await Promise.all([
    runnerProfileDb(() =>
      prisma.webImage.findMany({
        where: {
          runnerId: { in: [...ids] },
          typeId: PORTRAIT_WEBIMAGE_TYPE_ID,
          image: { not: null },
        },
        select: { runnerId: true },
      }),
    ),
    runnerProfileDb(() =>
      prisma.runnerPortraitMeta.findMany({
        where: { runnerId: { in: [...ids] } },
        select: { runnerId: true, updatedAt: true },
      }),
    ),
  ]);
  const versions = new Map(metas.map((m) => [m.runnerId, portraitVersionOf(m.updatedAt)]));
  const out = new Map<string, string | null>();
  for (const row of rows) {
    if (row.runnerId) out.set(row.runnerId, versions.get(row.runnerId) ?? null);
  }
  return out;
}

/** Všechny výsledky jako [id běžce, ročník, čas] pro „Nejčastější soupeře“ (tag „stats“). */
export const getDuelResultRows = unstable_cache(
  async (): Promise<RivalRow[]> =>
    (
      await runnerProfileDb(() =>
        prisma.result.findMany({ select: { runnerId: true, year: true, time: true } }),
      )
    ).map((row) => [row.runnerId, row.year, row.time] as const),
  ["duel-result-rows-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

/** Věk kategorií (0 = traťový rekord, jinak věková kategorie) pro Z7. */
export const getDuelCategoryAges = unstable_cache(
  async (): Promise<[string, number][]> =>
    (
      await runnerProfileDb(() => prisma.category.findMany({ select: { id: true, age: true } }))
    ).map((row) => [row.id, row.age]),
  ["duel-category-ages-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG] },
);

export type CommonPhoto = { id: number; year: number; caption: string };

/** S7 – fotky, na kterých jsou otagovaní oba běžci (jen s obrázkem), od nejnovějších. */
export async function loadCommonPhotos(a: string, b: string): Promise<CommonPhoto[]> {
  const rows = await runnerProfileDb(() =>
    prisma.runnerPhoto.findMany({
      where: { runnerId: { in: [a, b] }, photo: { hasImage: true } },
      select: {
        photoId: true,
        runnerId: true,
        photo: {
          select: { year: true, debugText: true, location: { select: { desc: true } } },
        },
      },
    }),
  );
  const seen = new Map<number, Set<string>>();
  for (const row of rows)
    (seen.get(row.photoId) ?? seen.set(row.photoId, new Set()).get(row.photoId)!).add(row.runnerId);
  const photos = new Map<number, CommonPhoto>();
  for (const row of rows) {
    if (seen.get(row.photoId)!.size < 2) continue;
    photos.set(row.photoId, {
      id: row.photoId,
      year: row.photo.year,
      caption: (row.photo.location?.desc || row.photo.debugText || "").trim(),
    });
  }
  return [...photos.values()].sort((x, y) => y.year - x.year || y.id - x.id);
}

export type DuelPortraitState = { has: boolean; version: string | null };

/** Kompletní spočítaná data souboje dvojice v prostém JSON pro unstable_cache. */
export type CachedDuelData = {
  duel: Duel;
  portraits: { a: DuelPortraitState; b: DuelPortraitState };
  photos: CommonPhoto[];
  records: { a: { course: number; age: number }; b: { course: number; age: number } };
};

const getCanonicalDuelData = unstable_cache(
  async (first: string, second: string): Promise<CachedDuelData | null> => {
    const [a, b] = await Promise.all([loadDuelSide(first), loadDuelSide(second)]);
    if (!a || !b) return null;

    const [ranks, portraits, setters, categoryAges, photos] = await Promise.all([
      getDuelRankIndex(),
      loadDuelPortraits([first, second]),
      getRecordSettersByYear(),
      getDuelCategoryAges(),
      loadCommonPhotos(first, second),
    ]);
    const duel = computeDuel(a, b, ranks);
    const ages = new Map(categoryAges);
    return {
      duel,
      portraits: {
        a: { has: portraits.has(first), version: portraits.get(first) ?? null },
        b: { has: portraits.has(second), version: portraits.get(second) ?? null },
      },
      photos,
      records: {
        a: recordCounts(setters, ages, first),
        b: recordCounts(setters, ages, second),
      },
    };
  },
  ["duel-pair-v1"],
  { revalidate: 3600, tags: [STATS_CACHE_TAG, PHOTOS_CACHE_TAG] },
);

/**
 * Spočítaný souboj dvojice z cache (tag „stats“ a „photos“, TTL 1 h).
 * Kanonický klíč seřazené dvojice sdílí cache mezi A vs B i prohozeným B vs A.
 */
export const loadDuelPageData = cache(
  async (id: string, id2: string): Promise<CachedDuelData | null> => {
    if (!isDuelRunnerId(id) || !isDuelRunnerId(id2) || id === id2) return null;
    const { first, second, swapped } = canonicalDuelPair(id, id2);
    const data = await getCanonicalDuelData(first, second);
    if (!data) return null;
    if (!swapped) return data;
    return {
      duel: swapDuel(data.duel),
      portraits: { a: data.portraits.b, b: data.portraits.a },
      photos: data.photos,
      records: { a: data.records.b, b: data.records.a },
    };
  },
);

/** Jména běžců podle ID (Z11). */
export async function loadRunnerNames(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await runnerProfileDb(() =>
    prisma.runner.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }),
  );
  // Nejčastější soupeři na profilu (sekce Souboj): "Jméno Příjmení".
  return new Map(rows.map((row) => [row.id, givenNameFirst(row.name) || row.id]));
}

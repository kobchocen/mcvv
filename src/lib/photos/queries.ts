import { unstable_cache } from "next/cache";

import { isNoClub } from "@/lib/clubs/core";
import { prisma } from "@/lib/db/client";
import { photoResultsJoin } from "./filters";
import type { PhotoMeta } from "./gallery";
import { isPublicPhoto } from "./share";

const REVALIDATE_SECONDS = 600;
export const PHOTOS_CACHE_TAG = "photos";

/** Homepage candidates: metadata only, served by index (rok, has_image). Never reads blobs. */
export const getHomepagePhotoCandidates = unstable_cache(
  async (minYear: number): Promise<PhotoMeta[]> =>
    prisma.photo.findMany({
      where: { hasImage: true, year: { gte: minYear } },
      select: { id: true, width: true, height: true },
    }),
  ["homepage-photo-candidates"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/** Number of public gallery photos of one year (`has_image`) — same set the gallery lists for `?year=`. */
export const countYearPublicPhotos = unstable_cache(
  async (year: number): Promise<number> => prisma.photo.count({ where: { year, hasImage: true } }),
  ["count-year-public-photos"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/** Photo counts per year for the gallery year switcher. */
export const getPhotoYearCounts = unstable_cache(
  async (): Promise<{ year: number; count: number }[]> => {
    const rows = await prisma.photo.groupBy({
      by: ["year"],
      where: { hasImage: true },
      _count: { id: true },
      orderBy: { year: "desc" },
    });
    return rows.map((row) => ({ year: row.year, count: row._count.id }));
  },
  ["photo-year-counts"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

const GALLERY_SELECT = {
  id: true,
  year: true,
  debugText: true,
  width: true,
  height: true,
  location: { select: { desc: true } },
  runners: {
    select: { runnerId: true, runner: { select: { name: true } } },
    orderBy: { orderFromLeft: "asc" },
  },
} as const;

/** Gallery listing for one year (no image column). */
export const getGalleryPhotos = unstable_cache(
  async (year: number) =>
    prisma.photo.findMany({
      where: { year, hasImage: true },
      select: GALLERY_SELECT,
      orderBy: { id: "asc" },
    }),
  ["gallery-photos-v3"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/** Optional narrowing of the gallery listing / counts by club and category (#photos-filters). */
export type PhotoScope = { year: number | null; clubId?: string; categoryId?: string };

/**
 * Gallery listing narrowed to the photos of runners with a result in the edition of the photo
 * for the given club and/or category (`year` null = every edition, newest first).
 */
export const getFilteredGalleryPhotos = unstable_cache(
  async (scope: PhotoScope) => {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      SELECT DISTINCT f.id ${photoResultsJoin(scope)}`;
    if (rows.length === 0) return [];
    return prisma.photo.findMany({
      where: { id: { in: rows.map((row) => Number(row.id)) } },
      select: GALLERY_SELECT,
      orderBy: [{ year: "desc" }, { id: "asc" }],
    });
  },
  ["gallery-photos-filtered-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/**
 * Public photos of one club for its profile: photos of runners who raced for the club in the
 * year of the photo (same match as the gallery's `?klub=`), newest edition first.
 */
export const getClubPhotos = unstable_cache(
  async (clubId: string): Promise<{ id: number; year: number }[]> => {
    const rows = await prisma.$queryRaw<{ id: number; year: number }[]>`
      SELECT DISTINCT f.id AS id, f.rok AS year ${photoResultsJoin({ clubId })}
      ORDER BY f.rok DESC, f.id ASC`;
    return rows.map((row) => ({ id: Number(row.id), year: Number(row.year) }));
  },
  ["club-photos-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/** Names of all categories from the category registry (`cis_mcvv_kateg`), whether or not they have photos. */
export const getCategoryNames = unstable_cache(
  async (): Promise<{ id: string; name: string }[]> =>
    prisma.category.findMany({ select: { id: true, name: true } }),
  ["category-names-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

export type PhotoFilterOption = { id: string; name: string; count: number };

/**
 * Categories that have photos in the scope (one year or all), with the number of photos of
 * their runners; ordered like the results (`cis_mcvv_kateg.sort`).
 */
export const getCategoryPhotoCounts = unstable_cache(
  async (year: number | null): Promise<PhotoFilterOption[]> => {
    const [rows, categories] = await Promise.all([
      prisma.$queryRaw<{ id: string; n: number | bigint }[]>`
        SELECT t.kateg_id AS id, COUNT(DISTINCT f.id) AS n ${photoResultsJoin({ year })}
        GROUP BY t.kateg_id`,
      prisma.category.findMany({ select: { id: true, name: true, sort: true } }),
    ]);
    const counts = new Map(rows.map((row) => [row.id.toUpperCase(), Number(row.n)]));
    return categories
      .filter((category) => (counts.get(category.id.toUpperCase()) ?? 0) > 0)
      .sort((a, b) => a.sort - b.sort)
      .map((category) => ({
        id: category.id,
        name: category.name,
        count: counts.get(category.id.toUpperCase()) ?? 0,
      }));
  },
  ["category-photo-counts-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/**
 * Clubs that have photos in the scope (one year or all), with the number of photos of their
 * runners, by name. The name is the club's name in the selected edition (else its newest
 * one); runners without a club are left out.
 */
export const getClubPhotoCounts = unstable_cache(
  async (year: number | null): Promise<PhotoFilterOption[]> => {
    const rows = await prisma.$queryRaw<
      { id: string; year: number | bigint; n: number | bigint }[]
    >`
      SELECT t.klub_id AS id, f.rok AS year, COUNT(DISTINCT f.id) AS n ${photoResultsJoin({ year })}
      GROUP BY t.klub_id, f.rok`;
    if (rows.length === 0) return [];
    const ids = [...new Set(rows.map((row) => row.id))];
    const names = await prisma.club.findMany({
      where: { id: { in: ids } },
      select: { id: true, year: true, name: true },
    });
    // Name of the club in the selected edition, else in its newest edition.
    const latest = new Map<string, { year: number; name: string }>();
    for (const row of names) {
      const key = row.id.toUpperCase();
      const known = latest.get(key);
      const better =
        !known ||
        (year !== null && row.year === year) ||
        (known.year !== year && row.year > known.year);
      if (better) latest.set(key, { year: row.year, name: row.name });
    }
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = row.id.toUpperCase();
      counts.set(key, (counts.get(key) ?? 0) + Number(row.n));
    }
    return [...counts]
      .map(([id, count]) => ({ id, name: latest.get(id)?.name ?? "", count }))
      .filter((club) => club.name.trim() !== "" && !isNoClub(club.name))
      .sort((a, b) => a.name.localeCompare(b.name, "cs"));
  },
  ["club-photo-counts-v1"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

/**
 * One photo for its permalink (no image column). Null when the photo does not exist or is
 * not published in the gallery (has_image = false) — the permalink then answers 404.
 */
export const getPublicPhoto = unstable_cache(
  async (id: number) => {
    const photo = await prisma.photo.findUnique({
      where: { id },
      select: { id: true, year: true, width: true, height: true, hasImage: true },
    });
    return isPublicPhoto(photo) ? photo : null;
  },
  ["public-photo"],
  { revalidate: REVALIDATE_SECONDS, tags: [PHOTOS_CACHE_TAG] },
);

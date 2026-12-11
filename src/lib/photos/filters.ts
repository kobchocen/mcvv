import { Prisma } from "@prisma/client";

/** Gallery filters from the query string (`?year=`, `?klub=`, `?kategorie=`, `?bezec=`). */
export type GalleryFilters = {
  /** Edition; null = newest edition, or every edition when a club/category filter is set. */
  year: number | null;
  /** `cis_klub.id` (club identity across editions, #104). */
  clubId?: string;
  /** `cis_mcvv_kateg.id` (one character). */
  categoryId?: string;
  /** Runner id (`?bezec=`). */
  runnerId?: string;
};

export type GalleryQuery = Readonly<{
  year?: string;
  klub?: string;
  kategorie?: string;
  bezec?: string;
}>;

const CLUB_ID = /^[A-Za-z0-9]{1,8}$/;
const CATEGORY_ID = /^[A-Za-z0-9]$/;

function single(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const text = raw?.trim();
  return text ? text : undefined;
}

/** Parses the gallery query; malformed or empty values are ignored. */
export function parseGalleryFilters(query: {
  [K in keyof GalleryQuery]?: string | string[] | undefined;
}): GalleryFilters {
  const yearRaw = single(query.year);
  const year = yearRaw ? Number(yearRaw) : null;
  const club = single(query.klub);
  const category = single(query.kategorie);
  return {
    year: year !== null && Number.isInteger(year) ? year : null,
    clubId: club && CLUB_ID.test(club) ? club.toUpperCase() : undefined,
    categoryId: category && CATEGORY_ID.test(category) ? category.toUpperCase() : undefined,
    runnerId: single(query.bezec),
  };
}

/** Club or category filter set: the listing spans every edition unless a year is given. */
export function hasPhotoFilter(filters: Pick<GalleryFilters, "clubId" | "categoryId">): boolean {
  return Boolean(filters.clubId || filters.categoryId);
}

/** Gallery path + query for a filter combination, e.g. `/fotogalerie?year=2024&kategorie=L`. */
export function galleryHref(filters: Partial<GalleryFilters>): string {
  const params = new URLSearchParams();
  if (filters.year) params.set("year", String(filters.year));
  if (filters.clubId) params.set("klub", filters.clubId);
  if (filters.categoryId) params.set("kategorie", filters.categoryId);
  if (filters.runnerId) params.set("bezec", filters.runnerId);
  const query = params.toString();
  return query ? `/fotogalerie?${query}` : "/fotogalerie";
}

/**
 * Photos of runners who started in the edition of the photo: `mcvv_bezec_fotka` joined to the
 * runner's result (`mcvv_time`) of the SAME year, optionally narrowed to a club and/or category.
 * Both filters apply to the same result row (the runner on the photo raced for that club in
 * that category). Photos without tagged runners never match a club/category filter.
 */
export function photoResultsJoin(filters: {
  year?: number | null;
  clubId?: string;
  categoryId?: string;
}): Prisma.Sql {
  const where: Prisma.Sql[] = [Prisma.sql`f.has_image = 1`];
  if (filters.year) where.push(Prisma.sql`f.rok = ${filters.year}`);
  if (filters.clubId) where.push(Prisma.sql`t.klub_id = ${filters.clubId}`);
  if (filters.categoryId) where.push(Prisma.sql`t.kateg_id = ${filters.categoryId}`);
  return Prisma.sql`
    FROM mcvv_fotky f
    JOIN mcvv_bezec_fotka bf ON bf.fotka_id = f.id
    JOIN mcvv_time t ON t.bezec_id = bf.bezec_id AND t.rok = f.rok
    WHERE ${Prisma.join(where, " AND ")}`;
}

/** Label of the active filter chip, e.g. `dorostenci · 2024`. */
export function filterLabel(parts: {
  club?: string | null;
  category?: string | null;
  year?: number | null;
}): string {
  return [parts.club, parts.category, parts.year ? String(parts.year) : null]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

/**
 * Name of a category from the category registry (not from the photo counts, which leave out
 * categories without photos). Falls back to the id for an unknown category.
 */
export function categoryNameOf(
  categoryId: string,
  registry: readonly { id: string; name: string }[],
): string {
  const key = categoryId.toUpperCase();
  return registry.find((row) => row.id.toUpperCase() === key)?.name ?? categoryId;
}

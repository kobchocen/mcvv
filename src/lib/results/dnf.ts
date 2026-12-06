import { prisma } from "@/lib/db/client";

/**
 * Oficiální DNF ročníku (#538, `mcvv_time_dnf`): jen pro zobrazení pod klasifikovanými ve
 * výsledcích ročníku, v archivu a v historii profilu. Statistiky tuto tabulku nikdy nečtou.
 */
export type YearDnfRow = {
  runnerId: string;
  year: number;
  clubId: string;
  categoryId: string;
  bib: number;
  runnerName: string | null;
  clubName: string | null;
  /** Aktuální jméno z `cis_bezec` (fallback, když u ročníku jméno chybí). */
  currentName: string | null;
};

export async function loadDnfRows(where: { year?: number; runnerId?: string }) {
  const rows = await prisma.resultDnf.findMany({
    where,
    orderBy: [{ year: "desc" }, { bib: "asc" }],
  });
  if (rows.length === 0) return [] as YearDnfRow[];
  const runners = await prisma.runner.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.runnerId))] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(runners.map((r) => [r.id, r.name]));
  return rows.map((r) => ({ ...r, currentName: nameOf.get(r.runnerId) ?? null }));
}

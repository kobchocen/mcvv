/**
 * Rezervní čísla pro dohlášky na místě – uložení v `mcvv_setting` (klíč `onsite_reserve_<rok>`,
 * JSON), bez migrace. Rezerva je per ročník, takže testovací ročník (stínový) ji nemá.
 */
import { prisma } from "@/lib/db/client";
import { loadPublicStartList, loadStartSettings } from "@/lib/race/startlist-load";

import {
  parseReserve,
  planReserve,
  reserveSettingKey,
  serializeReserve,
  RESERVE_TOTAL_MAX,
  type CategoryCount,
  type OnsiteReserve,
  type PlannedReserve,
} from "./onsite-reserve-core";

export async function loadReserve(year: number): Promise<OnsiteReserve | null> {
  const row = await prisma.setting.findUnique({ where: { key: reserveSettingKey(year) } });
  return parseReserve(row?.text);
}

/** Obsazená čísla ročníku (přihlášky + startovka). */
export async function liveTakenBibs(year: number): Promise<Set<number>> {
  const [lines, imported] = await Promise.all([
    prisma.registrationLine.findMany({ where: { year, bib: { gt: 0 } }, select: { bib: true } }),
    prisma.startEntry.findMany({ where: { year, bib: { gt: 0 } }, select: { bib: true } }),
  ]);
  return new Set<number>([...lines.map((l) => l.bib!), ...imported.map((r) => r.bib)]);
}

/** Počet přihlášených (veřejná startovka, bez stornovaných) podle kategorie. */
export async function categoryRunnerCounts(year: number): Promise<CategoryCount[]> {
  const settings = await loadStartSettings(year);
  const { rows } = await loadPublicStartList(year, settings.model);
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
  return [...counts]
    .map(([id, runners]) => ({ id, runners }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export type ReservePreview = {
  total: number;
  planned: PlannedReserve;
  existing: OnsiteReserve | null;
  counts: CategoryCount[];
};

export function validReserveTotal(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isInteger(n) && n >= 1 && n <= RESERVE_TOTAL_MAX ? n : null;
}

/** Návrh rezervy pro `total` bez uložení. */
export async function previewReserve(year: number, total: number): Promise<ReservePreview> {
  const [settings, existing, taken, counts] = await Promise.all([
    loadStartSettings(year),
    loadReserve(year),
    liveTakenBibs(year),
    categoryRunnerCounts(year),
  ]);
  const planned = planReserve({
    total,
    model: settings.model,
    ranges: settings.ranges,
    champions: [settings.champions.men, settings.champions.women],
    taken,
    categories: counts,
    existing,
  });
  return { total, planned, existing, counts };
}

/** Uloží rezervu pro `total` (použitá čísla zůstávají). */
export async function saveReserve(year: number, total: number): Promise<ReservePreview> {
  const preview = await previewReserve(year, total);
  const reserve: OnsiteReserve = {
    total,
    bibs: preview.planned.bibs,
    generatedAt: new Date().toISOString(),
  };
  const text = serializeReserve(reserve);
  await prisma.setting.upsert({
    where: { key: reserveSettingKey(year) },
    update: { text },
    create: { key: reserveSettingKey(year), text },
  });
  return preview;
}

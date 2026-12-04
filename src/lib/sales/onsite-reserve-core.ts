/**
 * Rezervní čísla pro dohlášky na místě – čisté funkce bez DB.
 *
 * Admin zadá jen CELKOVÝ počet rezervních čísel. Počet se rozdělí mezi kategorie úměrně počtu
 * přihlášených (metoda největšího zbytku, při `total >= počet kategorií` aspoň 1 pro každou).
 * Čísla každé kategorie jsou volné mezery ve startovní řadě v okně kategorie nebo vedle něj
 * (stejné pořadí jako návrh Pokladny, `freeOnsiteBibs`), bez čísel startovky, obhájců a čísel
 * rezervy jiných kategorií. Uložená rezerva se při změně počtu nepřebírá od nuly: použitá čísla
 * zůstávají vždy, nepoužitá (už vytištěná) co nejvíc.
 */
import type { BibRange } from "@/lib/race/start-settings";
import type { StartModel } from "@/lib/race/start-time";

import { freeOnsiteBibs } from "./onsite-bib-core";

/** Klíč v `mcvv_setting` pro rezervu ročníku. */
export function reserveSettingKey(year: number): string {
  return `onsite_reserve_${year}`;
}

export const RESERVE_TOTAL_MAX = 200;

export type OnsiteReserve = {
  /** Zadaný celkový počet (cíl rozdělení). */
  total: number;
  /** categoryId → čísla rezervy, vzestupně. */
  bibs: Record<string, number[]>;
  generatedAt: string;
};

export type CategoryCount = { id: string; runners: number };

/**
 * Rozdělí `total` mezi kategorie úměrně `runners` (největší zbytek). Kategorie bez běžců se
 * neúčastní. Když `total >= počet kategorií`, každá dostane aspoň 1 (chybějící se vezmou
 * z nejvíc obsazených). Výsledek je deterministický (shody: víc běžců, pak id).
 */
export function splitReserveTotal(
  total: number,
  categories: readonly CategoryCount[],
): Record<string, number> {
  const cats = categories.filter((c) => c.runners > 0);
  const out: Record<string, number> = {};
  if (!Number.isInteger(total) || total <= 0 || cats.length === 0) return out;
  const sum = cats.reduce((acc, c) => acc + c.runners, 0);
  const order = [...cats].sort((a, b) => b.runners - a.runners || a.id.localeCompare(b.id));
  const quota = new Map(order.map((c) => [c.id, (total * c.runners) / sum]));
  for (const c of order) out[c.id] = Math.floor(quota.get(c.id)!);
  let left = total - Object.values(out).reduce((acc, n) => acc + n, 0);
  const byRemainder = [...order].sort(
    (a, b) =>
      quota.get(b.id)! -
        Math.floor(quota.get(b.id)!) -
        (quota.get(a.id)! - Math.floor(quota.get(a.id)!)) ||
      b.runners - a.runners ||
      a.id.localeCompare(b.id),
  );
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left -= 1) {
    out[byRemainder[i].id] += 1;
  }
  if (total >= cats.length) {
    for (const c of [...order].reverse()) {
      while (out[c.id] === 0) {
        const donor = order.find((d) => out[d.id] > 1);
        if (!donor) break;
        out[donor.id] -= 1;
        out[c.id] += 1;
      }
    }
  }
  return out;
}

export type PlanReserveInput = {
  total: number;
  model: StartModel;
  ranges: readonly BibRange[];
  champions: readonly (number | null | undefined)[];
  /** Obsazená čísla ročníku (startovka + přihlášky), včetně už použitých čísel rezervy. */
  taken: ReadonlySet<number>;
  categories: readonly CategoryCount[];
  /** Dosavadní rezerva (null = první generování). */
  existing: OnsiteReserve | null;
};

export type PlannedReserve = {
  bibs: Record<string, number[]>;
  /** Čísla, která už měla rezervu a zůstala (použitá + nepoužitá). */
  kept: number[];
  /** Nepoužitá čísla dosavadní rezervy, která při snížení počtu odpadla. */
  dropped: number[];
  /** Kategorie, kde se nenašlo dost volných čísel. */
  short: string[];
};

/** Sestaví rezervu pro `total`; použitá čísla dosavadní rezervy nikdy nevypustí. */
export function planReserve(input: PlanReserveInput): PlannedReserve {
  const target = splitReserveTotal(input.total, input.categories);
  const existing = input.existing?.bibs ?? {};
  const reservedElsewhere = new Set<number>();
  const result: Record<string, number[]> = {};
  const kept: number[] = [];
  const dropped: number[] = [];
  const short: string[] = [];
  const ids = [
    ...new Set([
      ...input.categories.filter((c) => c.runners > 0).map((c) => c.id),
      ...Object.keys(existing),
    ]),
  ].sort();
  // 1) Co zůstává: použitá čísla vždy, nepoužitá do cílového počtu kategorie.
  for (const id of ids) {
    const old = [...(existing[id] ?? [])].sort((a, b) => a - b);
    const used = old.filter((bib) => input.taken.has(bib));
    const free = old.filter((bib) => !input.taken.has(bib));
    const want = target[id] ?? 0;
    const keepFree = free.slice(0, Math.max(0, want - used.length));
    dropped.push(...free.slice(keepFree.length));
    result[id] = [...used, ...keepFree];
    kept.push(...result[id]);
    for (const bib of result[id]) reservedElsewhere.add(bib);
  }
  // 2) Doplnit nová čísla z mezer v/u bloku kategorie.
  for (const id of ids) {
    const need = (target[id] ?? 0) - result[id].length;
    if (need > 0) {
      const blocked = new Set<number>([...input.taken, ...reservedElsewhere]);
      const picks = freeOnsiteBibs(
        {
          model: input.model,
          categoryId: id,
          ranges: input.ranges,
          taken: blocked,
          champions: input.champions,
        },
        need,
      ).map((pick) => pick.bib);
      for (const bib of picks) reservedElsewhere.add(bib);
      result[id].push(...picks);
      if (picks.length < need) short.push(id);
    }
    result[id].sort((a, b) => a - b);
  }
  for (const id of Object.keys(result)) {
    if (result[id].length === 0) delete result[id];
  }
  return {
    bibs: result,
    kept: kept.sort((a, b) => a - b),
    dropped: dropped.sort((a, b) => a - b),
    short,
  };
}

/** Všechna čísla rezervy (všechny kategorie), vzestupně. */
export function allReserveBibs(reserve: OnsiteReserve | null): number[] {
  if (!reserve) return [];
  return [...new Set(Object.values(reserve.bibs).flat())].sort((a, b) => a - b);
}

/** Bezpečné načtení uloženého JSON; neplatné = null (jako by rezerva neexistovala). */
export function parseReserve(text: string | null | undefined): OnsiteReserve | null {
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as Partial<OnsiteReserve>;
    if (!raw || typeof raw !== "object" || typeof raw.bibs !== "object" || raw.bibs === null) {
      return null;
    }
    const bibs: Record<string, number[]> = {};
    for (const [id, list] of Object.entries(raw.bibs)) {
      if (!/^[A-Za-z0-9]$/.test(id) || !Array.isArray(list)) continue;
      const nums = list.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 9999);
      if (nums.length > 0) bibs[id] = [...new Set(nums)].sort((a, b) => a - b);
    }
    return {
      total: Number.isInteger(raw.total)
        ? (raw.total as number)
        : Object.values(bibs).flat().length,
      bibs,
      generatedAt: typeof raw.generatedAt === "string" ? raw.generatedAt : "",
    };
  } catch {
    return null;
  }
}

export function serializeReserve(reserve: OnsiteReserve): string {
  return JSON.stringify(reserve);
}

/** Rezerva jedné kategorie pro Pokladnu: null = rezerva neexistuje (bez omezení). */
export function reserveForCategory(
  reserve: OnsiteReserve | null,
  categoryId: string,
): number[] | null {
  if (!reserve) return null;
  return reserve.bibs[categoryId] ?? [];
}

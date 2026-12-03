/**
 * Tisky pro závodní kancelář (MD-47, #398) – čisté funkce bez DB a bez PDF.
 *
 * Finanční odměny se berou z nastavení ročníku (`mcvv_info.fin_dosp_1–5`, `fin_vet_1–3`):
 * otevřené kategorie (věk 0, muži / ženy) dostávají odměny dospělých, veteránské kategorie
 * (věk nad 20, „nad 40 let“ …) odměny veteránů. Mládež finanční odměny nemá.
 */
import { YOUTH_MAX_AGE } from "@/lib/entries/category";

/** Sestavy sekce Tisky (`/api/admin/tisky?sestava=…`). */
export const OFFICE_PRINTS = [
  "prihlasky",
  "abeceda",
  "kategorie",
  "podpisy",
  "obalka",
  "poukazky",
] as const;
export type OfficePrint = (typeof OFFICE_PRINTS)[number];

export function isOfficePrint(value: string | null | undefined): value is OfficePrint {
  return typeof value === "string" && (OFFICE_PRINTS as readonly string[]).includes(value);
}

export type PrizeCategoryInput = {
  id: string;
  name: string;
  age: number;
  sex: string;
  sort: number;
};

export type PrizeSettings = {
  finAdult1: number | null;
  finAdult2: number | null;
  finAdult3: number | null;
  finAdult4: number | null;
  finAdult5: number | null;
  finVet1: number | null;
  finVet2: number | null;
  finVet3: number | null;
};

export type PrizeCategory = {
  categoryId: string;
  name: string;
  kind: "open" | "veteran";
  sex: "M" | "F";
  /** Částky podle umístění (index 0 = 1. místo), jen kladné částky v pořadí míst. */
  amounts: number[];
};

export type Prize = {
  /** Pořadové číslo odměny (1…n) přes všechny kategorie. */
  no: number;
  categoryId: string;
  category: string;
  place: number;
  amount: number;
};

/** Bankovky (Kč) pro rozpis hotovosti, od nejvyšší; mince jen kdyby částka nebyla po stovkách. */
export const CZK_DENOMINATIONS = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

/** Částky z nastavení: kladná celá čísla v pořadí míst, za první chybějící se nepokračuje. */
function amountsOf(values: readonly (number | null | undefined)[]): number[] {
  const out: number[] = [];
  for (const value of values) {
    if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) break;
    out.push(Math.round(value));
  }
  return out;
}

export function adultPrizeAmounts(settings: PrizeSettings): number[] {
  return amountsOf([
    settings.finAdult1,
    settings.finAdult2,
    settings.finAdult3,
    settings.finAdult4,
    settings.finAdult5,
  ]);
}

export function veteranPrizeAmounts(settings: PrizeSettings): number[] {
  return amountsOf([settings.finVet1, settings.finVet2, settings.finVet3]);
}

/** „muži nad 40 let“ → „Muži nad 40 let“. */
export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("cs") + text.slice(1);
}

const SEX_ORDER: Record<string, number> = { M: 0, F: 1, Z: 1, Ž: 1 };

function sexRank(sex: string): number {
  return SEX_ORDER[sex.toUpperCase()] ?? 2;
}

/** Pohlaví kategorie (číselník používá M/F). */
export function categorySex(sex: string): "M" | "F" {
  return sexRank(sex) === 0 ? "M" : "F";
}

/**
 * Kategorie s finančními odměnami v pořadí vyhlašování: nejdřív muži a ženy (otevřené),
 * pak veteráni podle věku (40, 50, …) a v rámci věku muži před ženami.
 */
export function prizeCategories(
  categories: readonly PrizeCategoryInput[],
  settings: PrizeSettings,
): PrizeCategory[] {
  const adult = adultPrizeAmounts(settings);
  const veteran = veteranPrizeAmounts(settings);
  const open = categories
    .filter((category) => category.age === 0)
    .sort((a, b) => sexRank(a.sex) - sexRank(b.sex) || a.sort - b.sort);
  const veterans = categories
    .filter((category) => category.age > YOUTH_MAX_AGE)
    .sort((a, b) => a.age - b.age || sexRank(a.sex) - sexRank(b.sex) || a.sort - b.sort);
  return [
    ...open.map((category) => ({
      categoryId: category.id,
      name: capitalize(category.name),
      kind: "open" as const,
      sex: categorySex(category.sex),
      amounts: adult,
    })),
    ...veterans.map((category) => ({
      categoryId: category.id,
      name: capitalize(category.name),
      kind: "veteran" as const,
      sex: categorySex(category.sex),
      amounts: veteran,
    })),
  ].filter((category) => category.amounts.length > 0);
}

export function prizeList(categories: readonly PrizeCategory[]): Prize[] {
  const prizes: Prize[] = [];
  for (const category of categories) {
    category.amounts.forEach((amount, index) => {
      prizes.push({
        no: prizes.length + 1,
        categoryId: category.categoryId,
        category: category.name,
        place: index + 1,
        amount,
      });
    });
  }
  return prizes;
}

/** Rozpis částky na bankovky (hladově od nejvyšší): [[hodnota, kusů], …]. */
export function splitNotes(
  amount: number,
  denominations: readonly number[] = CZK_DENOMINATIONS,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let rest = Math.max(0, Math.round(amount));
  for (const value of denominations) {
    const count = Math.floor(rest / value);
    if (count > 0) {
      out.push([value, count]);
      rest -= count * value;
    }
  }
  return out;
}

/** Součet bankovek přes všechny odměny, od nejvyšší hodnoty. */
export function noteTotals(prizes: readonly { amount: number }[]): Array<[number, number]> {
  const counts = new Map<number, number>();
  for (const prize of prizes) {
    for (const [value, count] of splitNotes(prize.amount)) {
      counts.set(value, (counts.get(value) ?? 0) + count);
    }
  }
  return [...counts.entries()].sort((a, b) => b[0] - a[0]);
}

export function prizeTotal(prizes: readonly { amount: number }[]): number {
  return prizes.reduce((sum, prize) => sum + prize.amount, 0);
}

const THIN_NBSP = "\u202F";
const NBSP = "\u00A0";

/** „3 000“ (úzká nezlomitelná mezera po tisících). */
export function formatThousands(value: number): string {
  const sign = value < 0 ? "-" : "";
  return sign + String(Math.abs(Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, THIN_NBSP);
}

/** „3 000 Kč“. */
export function formatKc(value: number): string {
  return `${formatThousands(value)}${NBSP}Kč`;
}

/** Rozpis bankovek jako text: „2 000 + 1 000“, u více kusů „2× 200“. */
export function notesText(amount: number): string {
  return splitNotes(amount)
    .map(([value, count]) => (count > 1 ? `${count}×${NBSP}` : "") + formatThousands(value))
    .join(" + ");
}

// ---------------------------------------------------------------------------
// Kategorie s ročníky
// ---------------------------------------------------------------------------

export type CategoryYearsInput = PrizeCategoryInput & {
  bibFrom: number | null;
  bibTo: number | null;
};

export type CategoryYearsRow = {
  id: string;
  name: string;
  sex: string;
  /** „2012 a mladší“, „1986 a starší“, „bez omezení“. */
  years: string;
  /** Rok narození od–do (null = bez hranice). */
  bornFrom: number | null;
  bornTo: number | null;
  bibs: string;
  runners: number;
  prizes: number[];
};

/** Rozsah ročníků narození kategorie pro rok závodu (věk = rok závodu − rok narození). */
export function categoryBirthYears(
  category: { age: number },
  raceYear: number,
): { bornFrom: number | null; bornTo: number | null; text: string } {
  if (category.age === 0) {
    return { bornFrom: null, bornTo: null, text: "bez omezení" };
  }
  const bound = raceYear - category.age;
  if (category.age <= YOUTH_MAX_AGE) {
    return { bornFrom: bound, bornTo: null, text: `${bound} a mladší` };
  }
  return { bornFrom: null, bornTo: bound, text: `${bound} a starší` };
}

export function categoryYearsRows(
  categories: readonly CategoryYearsInput[],
  raceYear: number,
  runnersByCategory: ReadonlyMap<string, number>,
  prizes: readonly PrizeCategory[],
): CategoryYearsRow[] {
  const prizeById = new Map(prizes.map((prize) => [prize.categoryId, prize.amounts]));
  return [...categories]
    .sort((a, b) => a.sort - b.sort)
    .map((category) => {
      const years = categoryBirthYears(category, raceYear);
      return {
        id: category.id,
        name: capitalize(category.name),
        sex: category.sex,
        years: years.text,
        bornFrom: years.bornFrom,
        bornTo: years.bornTo,
        bibs: category.bibFrom && category.bibTo ? `${category.bibFrom}–${category.bibTo}` : "—",
        runners: runnersByCategory.get(category.id) ?? 0,
        prizes: prizeById.get(category.id) ?? [],
      };
    });
}

// ---------------------------------------------------------------------------
// Přihlášky
// ---------------------------------------------------------------------------

export type PaymentState = "paid" | "partial" | "unpaid" | "overpaid" | "free";

export function paymentState(fee: number, paid: number): PaymentState {
  if (fee <= 0) return paid > 0 ? "overpaid" : "free";
  if (paid <= 0) return "unpaid";
  if (paid < fee) return "partial";
  if (paid > fee) return "overpaid";
  return "paid";
}

export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = {
  paid: "Zaplaceno",
  partial: "Částečně zaplaceno",
  unpaid: "Nezaplaceno",
  overpaid: "Přeplaceno",
  free: "Bez startovného",
};

/** Typ přihlášky pro hlavičku: pořadatelé, dohláška na místě, klubová (víc běžců), jednotlivec. */
export function registrationKind(input: {
  id: number;
  organizerId: number;
  onsite: boolean;
  runners: number;
}): string {
  if (input.id === input.organizerId) return "Pořadatelé";
  if (input.onsite) return "Na místě";
  return input.runners > 1 ? "Hromadná" : "Jednotlivec";
}

/** Datum závodu pro tisky: „neděle 6. 12. 2026“. */
export function formatRaceDate(date: Date | null): string {
  if (!date) return "";
  const days = ["neděle", "pondělí", "úterý", "středa", "čtvrtek", "pátek", "sobota"];
  return `${days[date.getUTCDay()]} ${date.getUTCDate()}. ${date.getUTCMonth() + 1}. ${date.getUTCFullYear()}`;
}

/** Místo na podpisovém archu jako na loňském vzoru. */
export const SIGNATURE_VENUE = "Velká Veranda";

/** „MCVV 2026 · neděle 6. 12. 2026 · Velká Veranda“. */
export function signatureBanner(year: number, raceDate: string): string {
  return [`MCVV ${year}`, raceDate, SIGNATURE_VENUE].filter(Boolean).join(" · ");
}

export type ResultEntry = {
  categoryId: string;
  /** Čas v sekundách. */
  time: number;
  name: string;
  club: string;
};

export type SignatureRow = {
  place: number;
  amount: number;
  name: string | null;
};

export type SignatureBlock = { categoryId: string; name: string; rows: SignatureRow[] };
export type SignaturePage = { sex: "M" | "F"; blocks: SignatureBlock[] };

const NAME_COLLATOR = new Intl.Collator("cs", { sensitivity: "base" });

/**
 * Soutěžní pořadí (1, 2, 2, 4): shodný čas sdílí místo, další se přeskakuje.
 * Stejná logika jako oficiální výsledky (`/results/[year]`, PDF) a živé (`virtualRank`).
 */
export function competitionPlaces(times: readonly number[]): number[] {
  const order = times.map((_, index) => index).sort((a, b) => times[a]! - times[b]!);
  const places = Array.from({ length: times.length }, () => 0);
  let rank = 1;
  order.forEach((index, position) => {
    if (position > 0 && times[index] !== times[order[position - 1]!]) {
      rank = position + 1;
    }
    places[index] = rank;
  });
  return places;
}

function signatureRows(
  amounts: readonly number[],
  ranked: readonly ResultEntry[] | null,
): SignatureRow[] {
  if (ranked === null) {
    return amounts.map((amount, index) => ({ place: index + 1, amount, name: null }));
  }
  const places = competitionPlaces(ranked.map((row) => row.time));
  const rows: SignatureRow[] = [];
  ranked.forEach((entry, index) => {
    const place = places[index]!;
    if (place <= amounts.length) {
      rows.push({ place, amount: amounts[place - 1]!, name: entry.name });
    }
  });
  return rows;
}

/**
 * Podpisový arch: muži a ženy zvlášť (v PDF dva sloupce na jedné A4), uvnitř po kategoriích.
 * S výsledky je řádků tolik, kolik je odměněných lidí včetně shod (shoda na posledním
 * odměněném místě přidá řádek se stejnou částkou). Bez výsledků zůstanou prázdné řádky
 * podle počtu míst.
 */
export function buildSignaturePages(
  categories: readonly PrizeCategory[],
  results: readonly ResultEntry[] | null,
): SignaturePage[] {
  const byCategory = new Map<string, ResultEntry[]>();
  for (const row of results ?? []) {
    const list = byCategory.get(row.categoryId) ?? [];
    list.push(row);
    byCategory.set(row.categoryId, list);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => a.time - b.time || NAME_COLLATOR.compare(a.name, b.name));
  }
  const pages: SignaturePage[] = [];
  for (const sex of ["M", "F"] as const) {
    const blocks = categories
      .filter((category) => category.sex === sex)
      .map((category) => ({
        categoryId: category.categoryId,
        name: category.name,
        rows: signatureRows(
          category.amounts,
          results === null ? null : (byCategory.get(category.categoryId) ?? []),
        ),
      }))
      .filter((block) => block.rows.length > 0);
    if (blocks.length > 0) pages.push({ sex, blocks });
  }
  return pages;
}

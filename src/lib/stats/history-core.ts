/**
 * Historické výsledky (statistiky): čistá logika bez přístupu k DB – filtrování, hledání,
 * „jen nejlepší čas běžce“, pořadí a ztráta zvlášť pro muže a ženy, řazení a parametry URL.
 */
import { runnerBirthYear, runnerSex } from "./core";
import { runnerNameFor } from "@/lib/format/runner-name";
import { formatRaceTime } from "@/lib/utils";

export type HistorySex = "M" | "F";

/**
 * Pohlaví výsledku pro rozdělení na muže a ženy. Jediné místo, kde se to rozhoduje: dnes podle
 * 5. znaku ID běžce, stejně jako ostatní statistiky. Čtyři sporné výsledky (ID s mužským kódem,
 * ale ženská kategorie) se případně přepnou jen tady.
 */
export function historySex(row: Pick<HistoryRow, "runnerId" | "category">): HistorySex {
  return runnerSex(row.runnerId);
}

export type HistoryRow = {
  year: number;
  /** Čas v sekundách. */
  time: number;
  runnerId: string;
  /** Jméno platné v daném ročníku (jako ve výsledcích ročníku). */
  name: string;
  /**
   * Aktuální jméno běžce z číselníku, jen pro hledání: najde běžce i podle dnešního
   * jména, i když výsledek nese dřívější (např. dívčí) jméno.
   */
  currentName?: string | null;
  /** Název klubu v daném ročníku („" = bez klubu). */
  club: string;
  /** Slug profilu klubu; null = bez klubu. */
  clubSlug: string | null;
  /** Název kategorie z číselníku. */
  category: string;
  /** Věk = rok závodu − rok narození; null, když rok narození není platný. */
  age: number | null;
};

export type HistoryDataset = {
  rows: HistoryRow[];
  yearMin: number;
  yearMax: number;
  ageMin: number;
  ageMax: number;
};

export function historyAge(runnerId: string, year: number): number | null {
  const born = runnerBirthYear(runnerId);
  if (!Number.isFinite(born) || born < 1850 || born > year) return null;
  return year - born;
}

export function buildHistoryDataset(rows: HistoryRow[]): HistoryDataset {
  let yearMin = Infinity;
  let yearMax = -Infinity;
  let ageMin = Infinity;
  let ageMax = -Infinity;
  for (const row of rows) {
    yearMin = Math.min(yearMin, row.year);
    yearMax = Math.max(yearMax, row.year);
    if (row.age !== null) {
      ageMin = Math.min(ageMin, row.age);
      ageMax = Math.max(ageMax, row.age);
    }
  }
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
  return {
    rows,
    yearMin: finite(yearMin, 0),
    yearMax: finite(yearMax, 0),
    ageMin: finite(ageMin, 0),
    ageMax: finite(ageMax, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Parametry URL
// ---------------------------------------------------------------------------------------------

export const HISTORY_SORTS = ["cas", "bezec", "klub", "rok", "vek"] as const;
export type HistorySort = (typeof HISTORY_SORTS)[number];
export type HistoryDirection = "asc" | "desc";
export type HistoryView = "vsechny" | "nejlepsi";

/** Výchozí směr řazení sloupce (jméno a klub A–Z, čas a věk vzestupně, ročník od nejnovějšího). */
export const HISTORY_DEFAULT_DIRECTION: Record<HistorySort, HistoryDirection> = {
  cas: "asc",
  bezec: "asc",
  klub: "asc",
  rok: "desc",
  vek: "asc",
};

export const HISTORY_PER_PAGE = 100;
export const HISTORY_QUERY_MAX_LENGTH = 80;

export type HistoryQuery = {
  view: HistoryView;
  yearFrom: number;
  yearTo: number;
  ageFrom: number;
  ageTo: number;
  q: string;
  sort: HistorySort;
  direction: HistoryDirection;
  pageMen: number;
  pageWomen: number;
  /** Jen pro mobil: který blok je vidět. */
  sex: HistorySex;
};

export type HistoryBounds = Pick<HistoryDataset, "yearMin" | "yearMax" | "ageMin" | "ageMax">;
export type RawSearchParams = Record<string, string | string[] | undefined>;

const firstValue = (value: string | string[] | undefined): string =>
  ((Array.isArray(value) ? value[0] : value) ?? "").trim();

function parseIntIn(raw: string, min: number, max: number, fallback: number): number {
  if (!/^\d{1,4}$/.test(raw)) return fallback;
  return Math.min(Math.max(Number(raw), min), max);
}

function parsePage(raw: string): number {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 1 ? value : 1;
}

export function isHistorySort(value: string): value is HistorySort {
  return (HISTORY_SORTS as readonly string[]).includes(value);
}

/** Čte parametry URL; neplatné nebo chybějící hodnoty se vrátí na výchozí (celý rozsah dat). */
export function parseHistoryQuery(raw: RawSearchParams, bounds: HistoryBounds): HistoryQuery {
  let yearFrom = parseIntIn(firstValue(raw.od), bounds.yearMin, bounds.yearMax, bounds.yearMin);
  let yearTo = parseIntIn(firstValue(raw.do), bounds.yearMin, bounds.yearMax, bounds.yearMax);
  if (yearFrom > yearTo) [yearFrom, yearTo] = [yearTo, yearFrom];
  let ageFrom = parseIntIn(firstValue(raw.vek_od), bounds.ageMin, bounds.ageMax, bounds.ageMin);
  let ageTo = parseIntIn(firstValue(raw.vek_do), bounds.ageMin, bounds.ageMax, bounds.ageMax);
  if (ageFrom > ageTo) [ageFrom, ageTo] = [ageTo, ageFrom];
  const sortRaw = firstValue(raw.razeni);
  const sort: HistorySort = isHistorySort(sortRaw) ? sortRaw : "cas";
  const dirRaw = firstValue(raw.smer);
  const direction: HistoryDirection =
    dirRaw === "vzestupne"
      ? "asc"
      : dirRaw === "sestupne"
        ? "desc"
        : HISTORY_DEFAULT_DIRECTION[sort];
  return {
    view: firstValue(raw.zobrazeni) === "nejlepsi" ? "nejlepsi" : "vsechny",
    yearFrom,
    yearTo,
    ageFrom,
    ageTo,
    q: firstValue(raw.q).slice(0, HISTORY_QUERY_MAX_LENGTH),
    sort,
    direction,
    pageMen: parsePage(firstValue(raw.strana_m)),
    pageWomen: parsePage(firstValue(raw.strana_z)),
    sex: firstValue(raw.pohlavi) === "zeny" ? "F" : "M",
  };
}

/** Parametry URL bez výchozích hodnot, ve stálém pořadí (sdílitelný odkaz). */
export function historyQueryParams(
  query: HistoryQuery,
  bounds: HistoryBounds,
): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.view === "nejlepsi") params.zobrazeni = "nejlepsi";
  if (query.yearFrom !== bounds.yearMin) params.od = String(query.yearFrom);
  if (query.yearTo !== bounds.yearMax) params.do = String(query.yearTo);
  if (query.ageFrom !== bounds.ageMin) params.vek_od = String(query.ageFrom);
  if (query.ageTo !== bounds.ageMax) params.vek_do = String(query.ageTo);
  if (query.q) params.q = query.q;
  if (query.sort !== "cas") params.razeni = query.sort;
  if (query.direction !== HISTORY_DEFAULT_DIRECTION[query.sort]) {
    params.smer = query.direction === "asc" ? "vzestupne" : "sestupne";
  }
  if (query.pageMen > 1) params.strana_m = String(query.pageMen);
  if (query.pageWomen > 1) params.strana_z = String(query.pageWomen);
  if (query.sex === "F") params.pohlavi = "zeny";
  return params;
}

export function hasActiveFilters(query: HistoryQuery, bounds: HistoryBounds): boolean {
  return (
    query.yearFrom !== bounds.yearMin ||
    query.yearTo !== bounds.yearMax ||
    query.ageFrom !== bounds.ageMin ||
    query.ageTo !== bounds.ageMax ||
    query.q !== ""
  );
}

// ---------------------------------------------------------------------------------------------
// Filtrování a hledání
// ---------------------------------------------------------------------------------------------

/** Malá písmena bez diakritiky, jednotné mezery – pro hledání jména a klubu. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Každé slovo hledaného textu musí být obsaženo ve jménu běžce nebo v názvu klubu.
 * Hledá se ve jménu z daného ročníku i v aktuálním jménu běžce.
 */
export function matchesSearch(
  row: Pick<HistoryRow, "name" | "club"> & Partial<Pick<HistoryRow, "currentName">>,
  q: string,
): boolean {
  const tokens = normalizeSearch(q).split(" ").filter(Boolean);
  if (tokens.length === 0) return true;
  const club = normalizeSearch(row.club);
  const names = [row.name, row.currentName ?? ""].map((name) => `${normalizeSearch(name)} ${club}`);
  return names.some((haystack) => tokens.every((token) => haystack.includes(token)));
}

/**
 * Jméno v Historických výsledcích = stejné pravidlo jako ve výsledcích ročníku
 * (runnerNameFor("results")): jméno uložené u výsledku (mcvv_time.bezec_name), tedy
 * platné v daném roce, a jen když chybí, aktuální jméno z číselníku (cis_bezec.jmeno).
 */
export function historyRunnerName(
  storedName: string | null | undefined,
  currentName: string | null | undefined,
): string {
  return runnerNameFor("results", storedName, currentName) || "—";
}

export function filterHistoryRows(
  rows: readonly HistoryRow[],
  query: Pick<HistoryQuery, "yearFrom" | "yearTo" | "ageFrom" | "ageTo" | "q">,
  bounds: HistoryBounds,
): HistoryRow[] {
  const ageFiltered = query.ageFrom > bounds.ageMin || query.ageTo < bounds.ageMax;
  return rows.filter((row) => {
    if (row.year < query.yearFrom || row.year > query.yearTo) return false;
    if (ageFiltered && (row.age === null || row.age < query.ageFrom || row.age > query.ageTo)) {
      return false;
    }
    return matchesSearch(row, query.q);
  });
}

/** Nejlepší čas každého běžce mezi předanými řádky (při shodě dřívější ročník). */
export function bestPerRunner(rows: readonly HistoryRow[]): HistoryRow[] {
  const best = new Map<string, HistoryRow>();
  for (const row of rows) {
    const current = best.get(row.runnerId);
    if (
      !current ||
      row.time < current.time ||
      (row.time === current.time && row.year < current.year)
    ) {
      best.set(row.runnerId, row);
    }
  }
  return [...best.values()];
}

// ---------------------------------------------------------------------------------------------
// Pořadí, ztráta, řazení
// ---------------------------------------------------------------------------------------------

export type RankedHistoryRow = HistoryRow & {
  /** Pořadí podle času v rámci pohlaví; shodné časy mají stejné pořadí (9, 9, 9, 12). */
  rank: number;
  /** Ztráta na nejrychlejší výsledek ve výběru daného pohlaví, v sekundách. */
  gap: number;
};

function byTime(a: HistoryRow, b: HistoryRow): number {
  return (
    a.time - b.time ||
    a.year - b.year ||
    a.name.localeCompare(b.name, "cs") ||
    a.runnerId.localeCompare(b.runnerId)
  );
}

export function rankHistoryRows(rows: readonly HistoryRow[]): RankedHistoryRow[] {
  const sorted = [...rows].sort(byTime);
  const leader = sorted[0]?.time ?? 0;
  let rank = 0;
  let previousTime = -1;
  return sorted.map((row, index) => {
    if (row.time !== previousTime) {
      rank = index + 1;
      previousTime = row.time;
    }
    return { ...row, rank, gap: row.time - leader };
  });
}

export function sortRankedRows(
  rows: readonly RankedHistoryRow[],
  sort: HistorySort,
  direction: HistoryDirection,
): RankedHistoryRow[] {
  const sign = direction === "asc" ? 1 : -1;
  const compare = (a: RankedHistoryRow, b: RankedHistoryRow): number => {
    switch (sort) {
      case "bezec":
        return a.name.localeCompare(b.name, "cs");
      case "klub":
        return a.club.localeCompare(b.club, "cs");
      case "rok":
        return a.year - b.year;
      case "vek":
        return (a.age ?? Infinity) - (b.age ?? Infinity);
      case "cas":
        return a.time - b.time;
    }
  };
  return [...rows].sort((a, b) => {
    const primary = compare(a, b);
    if (primary !== 0) return primary * sign;
    return byTime(a, b);
  });
}

export type HistoryGroup = {
  /** Počet řádků po filtrech (výsledků, v režimu nejlepších časů běžců). */
  total: number;
  /** Všechny řádky skupiny seřazené podle zvoleného sloupce; stránkuje se až v zobrazení. */
  rows: RankedHistoryRow[];
};

export type HistoryResult = { men: HistoryGroup; women: HistoryGroup };

/** Celý výpočet stránky: filtry → (nejlepší čas) → rozdělení na muže a ženy → pořadí → řazení. */
export function computeHistory(dataset: HistoryDataset, query: HistoryQuery): HistoryResult {
  const filtered = filterHistoryRows(dataset.rows, query, dataset);
  const selected = query.view === "nejlepsi" ? bestPerRunner(filtered) : filtered;
  const group = (sex: HistorySex): HistoryGroup => {
    const ranked = rankHistoryRows(selected.filter((row) => historySex(row) === sex));
    return { total: ranked.length, rows: sortRankedRows(ranked, query.sort, query.direction) };
  };
  return { men: group("M"), women: group("F") };
}

/** Ztráta na nejrychlejšího, např. „+0:09“ (u nejrychlejšího „—“). */
export function formatGap(seconds: number): string {
  return seconds <= 0 ? "—" : `+${formatRaceTime(seconds)}`;
}

/**
 * Filtrování a řazení admin tabulky startovky (/admin/startovka).
 * Čistá logika bez I/O, aby šla pokrýt unit testy.
 */
import { clubKey, isNoClub } from "@/lib/clubs/core";

export const START_LIST_TABLE_SORTS = [
  "cislo",
  "cas",
  "jmeno",
  "rocnik",
  "klub",
  "prihlaska",
  "kategorie",
  "spec",
  "nasazeni",
  "or",
  "zamek",
  "poznamka",
] as const;

export type StartListTableSort = (typeof START_LIST_TABLE_SORTS)[number];
export type StartListTableDirection = "asc" | "desc";

/** Sentinel ve query `klub` pro běžce bez klubu. */
export const START_LIST_NO_CLUB = "-";

/** Výchozí řazení: číslo vzestupně (prázdná čísla na konci). */
export const START_LIST_TABLE_DEFAULT_SORT: StartListTableSort = "cislo";

export const START_LIST_TABLE_DEFAULT_DIRECTION: Record<
  StartListTableSort,
  StartListTableDirection
> = {
  cislo: "asc",
  cas: "asc",
  jmeno: "asc",
  rocnik: "asc",
  klub: "asc",
  prihlaska: "asc",
  kategorie: "asc",
  spec: "asc",
  nasazeni: "asc",
  or: "asc",
  zamek: "desc",
  poznamka: "asc",
};

export type StartListTableItem = {
  runnerId: string;
  name: string;
  birthYear: string;
  clubId: string;
  clubName: string;
  categoryId: string;
  categoryName: string;
  registrationId: number;
  bib: number | null;
  startSeconds: number | null;
  lastYearTime: number | null;
  personalBest: number | null;
  locked: boolean;
  note: string | null;
  registrationNote: string | null;
  specialKind: string | null;
};

export type StartListTableFilters = {
  categoryId?: string;
  club?: string;
  q?: string;
};

export function isStartListTableSort(value: unknown): value is StartListTableSort {
  return typeof value === "string" && (START_LIST_TABLE_SORTS as readonly string[]).includes(value);
}

export function parseStartListTableSort(raw: string | undefined): StartListTableSort {
  return isStartListTableSort(raw) ? raw : START_LIST_TABLE_DEFAULT_SORT;
}

/** Query hodnota `smer`, jen když se liší od výchozího směru sloupce. */
export function startListTableDirectionQuery(
  sort: StartListTableSort,
  direction: StartListTableDirection,
): "vzestupne" | "sestupne" | undefined {
  if (direction === START_LIST_TABLE_DEFAULT_DIRECTION[sort]) return undefined;
  return direction === "asc" ? "vzestupne" : "sestupne";
}

export function parseStartListTableDirection(
  raw: string | undefined,
  sort: StartListTableSort,
): StartListTableDirection {
  if (raw === "vzestupne") return "asc";
  if (raw === "sestupne") return "desc";
  return START_LIST_TABLE_DEFAULT_DIRECTION[sort];
}

/** Další směr po kliknutí na hlavičku: u nového sloupce výchozí, u aktivního přepnutí. */
export function nextStartListTableDirection(
  column: StartListTableSort,
  currentSort: StartListTableSort,
  currentDirection: StartListTableDirection,
): StartListTableDirection {
  if (column !== currentSort) return START_LIST_TABLE_DEFAULT_DIRECTION[column];
  return currentDirection === "asc" ? "desc" : "asc";
}

export function normalizeStartListSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function startListNoteText(
  row: Pick<StartListTableItem, "note" | "registrationNote">,
): string {
  return [row.note, row.registrationNote].filter(Boolean).join(" · ");
}

export function isStartListNoClub(row: Pick<StartListTableItem, "clubId" | "clubName">): boolean {
  return !clubKey(row.clubId) || isNoClub(row.clubName);
}

export function startListCategoryOptions(
  rows: readonly StartListTableItem[],
  catalog: readonly { id: string; name: string }[],
): { id: string; name: string }[] {
  const present = new Map<string, string>();
  for (const row of rows) {
    if (!present.has(row.categoryId)) {
      present.set(row.categoryId, row.categoryName);
    }
  }
  const options: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const category of catalog) {
    if (present.has(category.id)) {
      options.push({ id: category.id, name: category.name });
      seen.add(category.id);
    }
  }
  for (const [id, name] of present) {
    if (!seen.has(id)) options.push({ id, name });
  }
  return options;
}

export function startListClubOptions(rows: readonly StartListTableItem[]): {
  clubs: { id: string; name: string }[];
  hasNoClub: boolean;
} {
  const byId = new Map<string, string>();
  let hasNoClub = false;
  for (const row of rows) {
    if (isStartListNoClub(row)) {
      hasNoClub = true;
      continue;
    }
    const id = clubKey(row.clubId);
    if (!byId.has(id)) byId.set(id, row.clubName);
  }
  const clubs = [...byId.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "cs") || a.id.localeCompare(b.id, "cs"));
  return { clubs, hasNoClub };
}

export function parseStartListCategoryFilter(
  raw: string | undefined,
  rows: readonly StartListTableItem[],
): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  return rows.some((row) => row.categoryId === value) ? value : "";
}

export function parseStartListClubFilter(
  raw: string | undefined,
  rows: readonly StartListTableItem[],
): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  if (value === START_LIST_NO_CLUB) {
    return rows.some((row) => isStartListNoClub(row)) ? START_LIST_NO_CLUB : "";
  }
  const id = clubKey(value);
  return rows.some((row) => !isStartListNoClub(row) && clubKey(row.clubId) === id) ? id : "";
}

export function filterStartListTable(
  rows: readonly StartListTableItem[],
  filters: StartListTableFilters,
): StartListTableItem[] {
  const categoryId = (filters.categoryId ?? "").trim();
  const club = (filters.club ?? "").trim();
  const search = normalizeStartListSearch((filters.q ?? "").trim());
  return rows.filter((row) => {
    if (categoryId && row.categoryId !== categoryId) return false;
    if (club === START_LIST_NO_CLUB) {
      if (!isStartListNoClub(row)) return false;
    } else if (club && (isStartListNoClub(row) || clubKey(row.clubId) !== clubKey(club))) {
      return false;
    }
    if (!search) return true;
    return (
      normalizeStartListSearch(row.name).includes(search) ||
      normalizeStartListSearch(row.clubName).includes(search) ||
      String(row.bib ?? "") === search
    );
  });
}

function isEmptyNumber(value: number | null | undefined): boolean {
  return value == null || Number.isNaN(value);
}

function isEmptyText(value: string | null | undefined): boolean {
  return value == null || value.trim() === "";
}

/** Porovnání s prázdnými hodnotami vždy na konci, bez ohledu na směr. */
function compareNullable(
  emptyA: boolean,
  emptyB: boolean,
  cmp: number,
  direction: StartListTableDirection,
): number {
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1;
  if (emptyB) return -1;
  return direction === "desc" ? -cmp : cmp;
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, "cs");
}

function sortKey(
  row: StartListTableItem,
  sort: StartListTableSort,
): { empty: boolean; number?: number; text?: string } {
  switch (sort) {
    case "cislo":
      return { empty: isEmptyNumber(row.bib), number: row.bib ?? undefined };
    case "cas":
      return { empty: isEmptyNumber(row.startSeconds), number: row.startSeconds ?? undefined };
    case "jmeno":
      return { empty: isEmptyText(row.name), text: row.name };
    case "rocnik": {
      const year = Number.parseInt(row.birthYear, 10);
      return { empty: isEmptyNumber(year), number: year };
    }
    case "klub":
      return { empty: isStartListNoClub(row) || isEmptyText(row.clubName), text: row.clubName };
    case "prihlaska":
      return { empty: isEmptyNumber(row.registrationId), number: row.registrationId };
    case "kategorie":
      return {
        empty: isEmptyText(row.categoryName) && isEmptyText(row.categoryId),
        text: row.categoryName || row.categoryId,
      };
    case "spec":
      return { empty: isEmptyText(row.specialKind), text: row.specialKind ?? "" };
    case "nasazeni":
      return { empty: isEmptyNumber(row.lastYearTime), number: row.lastYearTime ?? undefined };
    case "or":
      return { empty: isEmptyNumber(row.personalBest), number: row.personalBest ?? undefined };
    case "zamek":
      return { empty: false, number: row.locked ? 1 : 0 };
    case "poznamka": {
      const note = startListNoteText(row);
      return { empty: isEmptyText(note), text: note };
    }
  }
}

function compareRows(
  a: StartListTableItem,
  b: StartListTableItem,
  sort: StartListTableSort,
  direction: StartListTableDirection,
): number {
  const left = sortKey(a, sort);
  const right = sortKey(b, sort);
  const cmp =
    left.number != null && right.number != null
      ? left.number - right.number
      : compareText(left.text ?? "", right.text ?? "");
  const ranked = compareNullable(left.empty, right.empty, cmp, direction);
  if (ranked !== 0) return ranked;
  return compareText(a.name, b.name) || a.runnerId.localeCompare(b.runnerId);
}

export function sortStartListTable(
  rows: readonly StartListTableItem[],
  sort: StartListTableSort = START_LIST_TABLE_DEFAULT_SORT,
  direction: StartListTableDirection = START_LIST_TABLE_DEFAULT_DIRECTION[sort],
): StartListTableItem[] {
  return [...rows].sort((a, b) => compareRows(a, b, sort, direction));
}

export function applyStartListTableView(
  rows: readonly StartListTableItem[],
  input: StartListTableFilters & {
    sort?: string;
    direction?: string;
  },
): StartListTableItem[] {
  const sort = parseStartListTableSort(input.sort);
  const direction = parseStartListTableDirection(input.direction, sort);
  return sortStartListTable(filterStartListTable(rows, input), sort, direction);
}

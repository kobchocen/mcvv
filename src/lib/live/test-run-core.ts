import {
  firstSundayOfDecember,
  pragueCalendarYear,
  zonedCivilToUtc,
} from "@/lib/date/race-schedule";

/**
 * Testovací běh nad produkcí (#186) – čistá logika bez DB. Spouštění je zrušené (A3,
 * 29. 11. 2026, nahradil ho Testovací režim B+); zůstává jen čtení uloženého běhu, jeho
 * ukončení s úklidem a skrývání jeho dat na veřejných výstupech.
 *
 * Admin v `/admin/den-zavodu/zive` spustí test a zvolí nulu (za 5 minut, přesný čas, dnes
 * v nulový čas ročníku – st_nula_s, výchozí 10:15 – nebo večerní generálka 20:15). Po dobu testu
 * je nula závodu přepsaná (zkušební nula), splitmakeři, Start a ruční časy fungují jako v den
 * závodu. Test se sám ukončí po
 * 3 h (`expiresAt`), nejpozději ale v den závodu 00:00 (Q70). Úklid je automatický (Q71).
 */

export const TEST_RUN_KEY = "live_test_run";
/** Délka testu od nuly (nebo od spuštění, je-li nula v minulosti). */
export const TEST_RUN_DURATION_MS = 3 * 60 * 60 * 1000;

export type TestRun = {
  id: string;
  startedAt: Date;
  zero: Date;
  expiresAt: Date;
  /** Admin, který test spustil (null = neznámý). */
  startedBy: number | null;
  /** Historicky klíče zařízení OBD vytvořené během testu; drží se jen kvůli uloženému stavu. */
  tokenIds: number[];
};

const ID_PATTERN = /^[a-z0-9]{4,32}$/;

export function serializeTestRun(run: TestRun): string {
  return JSON.stringify({
    id: run.id,
    startedAt: run.startedAt.toISOString(),
    zero: run.zero.toISOString(),
    expiresAt: run.expiresAt.toISOString(),
    startedBy: run.startedBy,
    tokenIds: run.tokenIds,
  });
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Stav z tabulky Setting; poškozený nebo cizí obsah = žádný test. */
export function parseTestRun(raw: string | null | undefined): TestRun | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  if (typeof obj.id !== "string" || !ID_PATTERN.test(obj.id)) return null;
  const startedAt = parseDate(obj.startedAt);
  const zero = parseDate(obj.zero);
  const expiresAt = parseDate(obj.expiresAt);
  if (!startedAt || !zero || !expiresAt) return null;
  const startedBy =
    typeof obj.startedBy === "number" && Number.isInteger(obj.startedBy) ? obj.startedBy : null;
  const tokenIds = Array.isArray(obj.tokenIds)
    ? [
        ...new Set(
          obj.tokenIds.filter((id): id is number => typeof id === "number" && Number.isInteger(id)),
        ),
      ].sort((a, b) => a - b)
    : [];
  return { id: obj.id, startedAt, zero, expiresAt, startedBy, tokenIds };
}

/** Den závodu 00:00 Europe/Prague: datum ročníku, jinak první neděle v prosinci. */
export function raceDayCutoff(raceDate: Date | null | undefined, year: number): Date {
  if (raceDate) {
    return zonedCivilToUtc(
      raceDate.getUTCFullYear(),
      raceDate.getUTCMonth() + 1,
      raceDate.getUTCDate(),
      0,
      0,
    );
  }
  return zonedCivilToUtc(year, 12, firstSundayOfDecember(year), 0, 0);
}

/**
 * Hranice pro testy: den závodu 00:00. Když nastavený ročník už proběhl (nový ještě není
 * založený), platí první neděle v prosinci aktuálního roku, po ní příštího.
 */
export function testCutoff(raceDate: Date | null | undefined, year: number, now: Date): Date {
  const DAY = 24 * 60 * 60 * 1000;
  const configured = raceDayCutoff(raceDate, year);
  if (now.getTime() < configured.getTime() + DAY) return configured;
  const pragueYear = pragueCalendarYear(now);
  const thisYear = raceDayCutoff(null, pragueYear);
  if (now.getTime() < thisYear.getTime() + DAY) return thisYear;
  return raceDayCutoff(null, pragueYear + 1);
}

/** Od dne závodu 00:00 (celý den závodu) test spustit nelze (Q70). */
export function testRunBlocked(now: Date, cutoff: Date): boolean {
  return now.getTime() >= cutoff.getTime();
}

/** Konec testu: 3 h od nuly (nebo od spuštění), nejpozději den závodu 00:00. */
export function testRunExpiry(startedAt: Date, zero: Date, cutoff: Date): Date {
  const base = Math.max(startedAt.getTime(), zero.getTime());
  return new Date(Math.min(base + TEST_RUN_DURATION_MS, cutoff.getTime()));
}

export function testRunExpired(run: TestRun, now: Date): boolean {
  return now.getTime() >= run.expiresAt.getTime();
}

/**
 * Okno testovacích dat pro úklid: od spuštění do teď, nikdy přes den závodu 00:00 – ostrá
 * data dne závodu se nesmažou ani při pozdním úklidu.
 */
export function testDataWindow(run: TestRun, now: Date, cutoff: Date): { from: Date; until: Date } {
  const until = Math.max(Math.min(now.getTime(), cutoff.getTime()), run.startedAt.getTime());
  return { from: run.startedAt, until: new Date(until) };
}

/**
 * Testovací data skrytá na veřejných online výsledcích (Q117): dokud je test uložený
 * (běžící, ale i vypršelý a ještě neuklizený), je vše od jeho spuštění do dne závodu 00:00
 * testovací – stejné okno jako úklid (`testDataWindow`), jen bez závislosti na „teď“, aby
 * se nic neobjevilo ani v mezeře mezi vypršením a úklidem. Bez testu null.
 */
export function publicHiddenWindow(
  run: TestRun | null,
  cutoff: Date,
): { from: Date; until: Date } | null {
  if (!run) return null;
  return {
    from: run.startedAt,
    until: new Date(Math.max(cutoff.getTime(), run.startedAt.getTime())),
  };
}

/** Záznam vznikl v okně testu (od spuštění včetně do dne závodu 00:00 bez něj). */
export function inHiddenWindow(
  at: Date | null | undefined,
  window: { from: Date; until: Date } | null,
): boolean {
  if (!window || !at) return false;
  const t = at.getTime();
  return t >= window.from.getTime() && t < window.until.getTime();
}

/**
 * Nula pro veřejné online výsledky: zkušební nula testu se veřejně nepoužije (plánované
 * starty zůstanou podle ostré nuly ročníku). Jiné přepsání nuly (mimo test) platí dál.
 */
export function publicZero(
  ctx: { zero: Date; officialZero: Date; zeroOverridden: boolean },
  run: TestRun | null,
  now: Date,
  cutoff: Date,
): Date {
  if (!run || !ctx.zeroOverridden) return ctx.zero;
  if (now.getTime() < cutoff.getTime() || ctx.zero.getTime() === run.zero.getTime()) {
    return ctx.officialZero;
  }
  return ctx.zero;
}

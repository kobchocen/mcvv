/**
 * „Ročník v číslech“ v archivu výsledků: přehled jednoho ročníku stejně jako karusel
 * „34. ročník v číslech“, spočítaný pro každý ročník ze všech výsledků. Vše je „stav k ročníku
 * Y“ – počítají se jen výsledky do Y včetně. Čistá funkce bez DB (testy, unstable_cache
 * v year-in-numbers-query.ts); výsledek je čisté JSON.
 *
 * Pohlaví podle 5. znaku ID, rok narození = první 4 znaky ID (core.ts), trať je ve všech
 * ročnících stejná. Muži a ženy jsou všude zvlášť.
 */
import { createClubResolver, type ClubResolver } from "@/lib/clubs/core";

import { personalRecordsByYear, runnerBirthYear, runnerSex, type RawResult } from "./core";
import { MAX_PLAUSIBLE_AGE, type Sex } from "./overview";

const SEXES: Sex[] = ["M", "F"];

/** Věk pro rekordy dle věku: stejný filtr jako /statistiky/vek. */
const MIN_RECORD_BIRTH_YEAR = 1920;
/** Histogram časů (G1): sloupce po 2 minutách od 14:00 do 60:00, poslední „60+“. */
export const HISTOGRAM_START = 14 * 60;
export const HISTOGRAM_STEP = 2 * 60;
export const HISTOGRAM_END = 60 * 60;
/** Věková pásma (G2, G7): po 10 letech, poslední „70+“. */
export const AGE_BAND_SIZE = 10;
export const AGE_BAND_LAST = 70;
/** G7: pásmo se ukáže jen s aspoň tolika běžci. */
export const AGE_GROUP_MIN_RUNNERS = 5;
/** D11: „klub se 3+ finišery“. */
export const CLUB_MIN_FINISHERS = 3;
/** G4: počet klubů v grafu. */
export const TOP_CLUBS = 10;
/** G8: počet míst v grafu odstupů. */
export const GAP_PLACES = 10;

export type BySex = Record<Sex, number>;
export type YearPerson = { runnerId: string; name: string; time: number };
export type AgedPerson = YearPerson & { age: number };

export type YearNumbers = {
  year: number;
  /** Pořadí ročníku (1993 = 1.). */
  edition: number;
  /** Předchozí ročník v datech; null u prvního (1993 se s ničím neporovnává). */
  previousYear: number | null;
  /** D1 Účast + D10 Podíl žen. */
  participants: { total: number; bySex: BySex; previous: number | null; womenPercent: number };
  /** D2 Nováčci: první výsledek běžce je v Y. */
  newcomers: { total: number; bySex: BySex; previous: number | null };
  /** D3 Osobní rekordy včetně prvních startů (jako Účast). */
  personalRecords: {
    total: number;
    bySex: BySex;
    withoutFirstStarts: number;
    previous: number | null;
  };
  /** D4 Průměrný čas v sekundách (zaokrouhleno). */
  averageTime: {
    all: number;
    bySex: Record<Sex, number | null>;
    previous: number | null;
    previousBySex: Record<Sex, number | null> | null;
  };
  /** D5 Traťové rekordy: kolik padlo v Y a stav rekordů k Y. */
  courseRecords: {
    broken: number;
    bySex: Record<
      Sex,
      {
        time: number;
        years: number[];
        holders: string[];
        brokenInYear: boolean;
      } | null
    >;
  };
  /** D6 Rekordy dle věku: věky, jejichž rekord k Y je z Y, včetně věku poprvé v Y. */
  ageRecords: { total: number; bySex: BySex; firstAges: number };
  /** D7 Všechny ročníky: běžci s výsledkem v každém ročníku do Y. */
  allEditions: { count: number; runners: { runnerId: string; name: string }[] };
  /** D8 Klub veteránů po Y: víc startů než polovina ročníků do Y. */
  veterans: { threshold: number; total: number; bySex: BySex };
  /** D9 Nejmladší a nejstarší v cíli (věk = Y − rok narození). */
  youngest: AgedPerson | null;
  oldest: AgedPerson | null;
  /** D11 Kluby: počet klubů a kolik běžců běželo za klub se 3+ finišery. */
  clubs: { clubs: number; inLargeClubs: number; percent: number };
  charts: YearCharts;
};

export type YearCharts = {
  /** G1 Histogram časů; label = začátek sloupce v minutách, poslední = HISTOGRAM_END („60+“). */
  histogram: { from: number; bySex: BySex }[];
  /** G2 Věková pyramida po pásmech (from = začátek pásma, poslední = AGE_BAND_LAST+). */
  pyramid: { from: number; bySex: BySex }[];
  /** G4 Kluby podle počtu běžců (nejvýš TOP_CLUBS). */
  topClubs: { name: string; slug: string | null; total: number; bySex: BySex }[];
  /** G5 Nováčci, běžci z loňska (z předchozího ročníku) a návraty po pauze. */
  returning: Record<Sex, { newcomers: number; previousYear: number; comeback: number }>;
  /** G7 Průměrný čas věkových pásem; average null = méně než AGE_GROUP_MIN_RUNNERS běžců. */
  ageGroups: Record<Sex, { from: number; count: number; average: number | null }[]>;
  /** G8 Odstupy mezi místy (prvních GAP_PLACES mužů a žen). */
  gaps: Record<
    Sex,
    (YearPerson & { place: number; behindWinner: number; behindPrevious: number })[]
  >;
};

export type YearSeriesPoint = { year: number; total: number; bySex: BySex; average: number };

export type YearInNumbers = {
  firstYear: number;
  lastYear: number;
  /** G3 Účast a průměrný čas přes všechny ročníky. */
  series: YearSeriesPoint[];
  years: YearNumbers[];
};

/** Práh Klubu veteránů: víc startů než polovina ročníků (stejně jako /statistiky/veterani). */
export function veteranThreshold(editions: number): number {
  return Math.round(editions / 2 + 0.5);
}

function emptyBySex(): BySex {
  return { M: 0, F: 0 };
}

function average(rows: readonly { time: number }[]): number | null {
  if (rows.length === 0) return null;
  return Math.round(rows.reduce((sum, row) => sum + row.time, 0) / rows.length);
}

function bandOf(age: number): number {
  return Math.min(AGE_BAND_LAST, Math.floor(age / AGE_BAND_SIZE) * AGE_BAND_SIZE);
}

function histogramBin(time: number): number {
  if (time >= HISTOGRAM_END) return HISTOGRAM_END;
  if (time < HISTOGRAM_START + HISTOGRAM_STEP) return HISTOGRAM_START;
  return HISTOGRAM_START + Math.floor((time - HISTOGRAM_START) / HISTOGRAM_STEP) * HISTOGRAM_STEP;
}

function validAge(row: RawResult): number | null {
  const born = runnerBirthYear(row.runnerId);
  const age = row.year - born;
  if (!Number.isFinite(born) || born <= 0 || age <= 0 || age > MAX_PLAUSIBLE_AGE) return null;
  return age;
}

function percent(part: number, whole: number): number {
  return whole ? Math.round((100 * part) / whole) : 0;
}

function byTime(a: RawResult, b: RawResult): number {
  return a.time - b.time || a.runnerId.localeCompare(b.runnerId);
}

export function computeYearInNumbers(
  results: readonly RawResult[],
  clubResolver: ClubResolver = createClubResolver(),
): YearInNumbers {
  const rows = results.filter((row) => row.time > 0);
  const years = [...new Set(rows.map((row) => row.year))].sort((a, b) => a - b);
  const byYear = new Map<number, RawResult[]>();
  for (const row of rows) {
    const list = byYear.get(row.year) ?? [];
    list.push(row);
    byYear.set(row.year, list);
  }
  const names = new Map<string, string>();
  for (const row of rows) {
    if (row.runnerName) names.set(row.runnerId, row.runnerName);
  }
  const nameOf = (runnerId: string) => names.get(runnerId) || "—";
  const person = (row: RawResult): YearPerson => ({
    runnerId: row.runnerId,
    name: row.runnerName || nameOf(row.runnerId),
    time: row.time,
  });
  const prs = personalRecordsByYear(rows);

  // Postupně narůstající stav „do Y“.
  const firstYear = new Map<string, number>();
  const lastYearOf = new Map<string, number>();
  const starts = new Map<string, number>();
  const bestBySex: Record<Sex, number> = { M: Infinity, F: Infinity };
  const recordYears: Record<Sex, { time: number; rows: RawResult[] }> = {
    M: { time: Infinity, rows: [] },
    F: { time: Infinity, rows: [] },
  };
  // rekordy dle věku: klíč „věk-pohlaví“ → nejlepší výsledek
  const ageBest = new Map<string, RawResult>();

  const out: YearNumbers[] = [];
  const series: YearSeriesPoint[] = [];
  let previous: YearNumbers | null = null;

  years.forEach((year, index) => {
    const cur = byYear.get(year) ?? [];
    const previousYear = index > 0 ? years[index - 1] : null;
    const ofSex = (sex: Sex) => cur.filter((row) => runnerSex(row.runnerId) === sex);
    const men = ofSex("M");
    const women = ofSex("F");
    const count = (list: readonly RawResult[]) => ({
      M: list.filter((row) => runnerSex(row.runnerId) === "M").length,
      F: list.filter((row) => runnerSex(row.runnerId) === "F").length,
    });

    // G5 – před aktualizací stavu (kdo už běžel dřív a kdo loni).
    const returning = {
      M: { newcomers: 0, previousYear: 0, comeback: 0 },
      F: { newcomers: 0, previousYear: 0, comeback: 0 },
    };
    for (const row of cur) {
      const last = lastYearOf.get(row.runnerId);
      const bucket = returning[runnerSex(row.runnerId)];
      if (last === undefined) bucket.newcomers += 1;
      else if (last === previousYear) bucket.previousYear += 1;
      else bucket.comeback += 1;
    }

    // D5 – traťový rekord padl, když je nejrychlejší v Y rychlejší než vše před Y.
    const brokenInYear: Record<Sex, boolean> = { M: false, F: false };
    for (const sex of SEXES) {
      const fastest = (sex === "M" ? men : women).reduce(
        (best, row) => Math.min(best, row.time),
        Infinity,
      );
      brokenInYear[sex] = Number.isFinite(bestBySex[sex]) && fastest < bestBySex[sex];
      bestBySex[sex] = Math.min(bestBySex[sex], fastest);
    }

    // aktualizace stavu do Y včetně
    for (const row of cur) {
      if (!firstYear.has(row.runnerId)) firstYear.set(row.runnerId, year);
      lastYearOf.set(row.runnerId, year);
      starts.set(row.runnerId, (starts.get(row.runnerId) ?? 0) + 1);
      const sex = runnerSex(row.runnerId);
      const record = recordYears[sex];
      if (row.time < record.time) {
        record.time = row.time;
        record.rows = [row];
      } else if (row.time === record.time) {
        record.rows.push(row);
      }
      const born = runnerBirthYear(row.runnerId);
      if (Number.isFinite(born) && born >= MIN_RECORD_BIRTH_YEAR && born <= year) {
        const key = `${year - born}-${sex}`;
        const best = ageBest.get(key);
        if (!best || row.time < best.time) ageBest.set(key, row);
      }
    }

    const newcomerRows = cur.filter((row) => firstYear.get(row.runnerId) === year);
    const prEvents = prs.get(year) ?? [];
    const prRows = prEvents.map((event) => ({ runnerId: event.runnerId }));

    const ageRecords = { total: 0, bySex: emptyBySex(), firstAges: 0 };
    const seenAges = new Set<string>();
    for (const row of byYear.get(year) ?? []) {
      const born = runnerBirthYear(row.runnerId);
      if (!Number.isFinite(born) || born < MIN_RECORD_BIRTH_YEAR || born > year) continue;
      const sex = runnerSex(row.runnerId);
      const key = `${year - born}-${sex}`;
      if (seenAges.has(key)) continue;
      seenAges.add(key);
      const best = ageBest.get(key);
      if (best?.year !== year) continue;
      ageRecords.total += 1;
      ageRecords.bySex[sex] += 1;
    }
    // věk, který se v Y objevil poprvé (dosud nikdo toho věku a pohlaví neběžel)
    const agesBefore = new Set<string>();
    for (const y of years.slice(0, index)) {
      for (const row of byYear.get(y) ?? []) {
        const born = runnerBirthYear(row.runnerId);
        if (!Number.isFinite(born) || born < MIN_RECORD_BIRTH_YEAR || born > y) continue;
        agesBefore.add(`${y - born}-${runnerSex(row.runnerId)}`);
      }
    }
    for (const key of seenAges) {
      if (!agesBefore.has(key) && ageBest.get(key)?.year === year) ageRecords.firstAges += 1;
    }

    const editions = index + 1;
    const allEditionRunners = [...starts.entries()]
      .filter(([, n]) => n === editions)
      .map(([runnerId]) => runnerId);
    const allEditions = {
      count: allEditionRunners.length,
      runners: cur
        .filter((row) => allEditionRunners.includes(row.runnerId))
        .sort(byTime)
        .map((row) => ({ runnerId: row.runnerId, name: row.runnerName || nameOf(row.runnerId) })),
    };

    const threshold = veteranThreshold(editions);
    const veterans = { threshold, total: 0, bySex: emptyBySex() };
    for (const [runnerId, n] of starts) {
      if (n >= threshold) {
        veterans.total += 1;
        veterans.bySex[runnerSex(runnerId)] += 1;
      }
    }

    let youngest: AgedPerson | null = null;
    let oldest: AgedPerson | null = null;
    for (const row of cur) {
      const age = validAge(row);
      if (age === null) continue;
      if (!youngest || age < youngest.age || (age === youngest.age && row.time < youngest.time)) {
        youngest = { ...person(row), age };
      }
      if (!oldest || age > oldest.age || (age === oldest.age && row.time < oldest.time)) {
        oldest = { ...person(row), age };
      }
    }

    // D11 + G4: kluby podle id (#104); bez klubu (000, „-“) se nepočítá.
    const clubMap = new Map<string, { name: string; slug: string | null; bySex: BySex }>();
    for (const row of cur) {
      const club = clubResolver.resolve(row.clubId, row.year, row.clubName);
      if (!club) continue;
      const entry = clubMap.get(club.mainId) ?? {
        name: club.name,
        slug: club.slug || null,
        bySex: emptyBySex(),
      };
      entry.bySex[runnerSex(row.runnerId)] += 1;
      clubMap.set(club.mainId, entry);
    }
    const clubRows = [...clubMap.values()].map((club) => ({
      ...club,
      total: club.bySex.M + club.bySex.F,
    }));
    const inLargeClubs = clubRows
      .filter((club) => club.total >= CLUB_MIN_FINISHERS)
      .reduce((sum, club) => sum + club.total, 0);

    const histogram = new Map<number, BySex>();
    for (let from = HISTOGRAM_START; from <= HISTOGRAM_END; from += HISTOGRAM_STEP) {
      histogram.set(from, emptyBySex());
    }
    const pyramid = new Map<number, BySex>();
    for (let from = 0; from <= AGE_BAND_LAST; from += AGE_BAND_SIZE) {
      pyramid.set(from, emptyBySex());
    }
    const bandRows: Record<Sex, Map<number, RawResult[]>> = { M: new Map(), F: new Map() };
    for (const row of cur) {
      const sex = runnerSex(row.runnerId);
      histogram.get(histogramBin(row.time))![sex] += 1;
      const age = validAge(row);
      if (age === null) continue;
      const band = bandOf(age);
      pyramid.get(band)![sex] += 1;
      const list = bandRows[sex].get(band) ?? [];
      list.push(row);
      bandRows[sex].set(band, list);
    }
    const ageGroups = {} as YearCharts["ageGroups"];
    const gaps = {} as YearCharts["gaps"];
    for (const sex of SEXES) {
      ageGroups[sex] = [...pyramid.keys()]
        .map((from) => {
          const list = bandRows[sex].get(from) ?? [];
          return {
            from,
            count: list.length,
            average: list.length >= AGE_GROUP_MIN_RUNNERS ? average(list) : null,
          };
        })
        .filter((group) => group.count > 0);
      const ordered = [...(sex === "M" ? men : women)].sort(byTime).slice(0, GAP_PLACES);
      gaps[sex] = ordered.map((row, i) => ({
        ...person(row),
        place: i + 1,
        behindWinner: row.time - ordered[0].time,
        behindPrevious: i === 0 ? 0 : row.time - ordered[i - 1].time,
      }));
    }
    // stejný čas = stejné místo
    for (const sex of SEXES) {
      for (let i = 1; i < gaps[sex].length; i += 1) {
        if (gaps[sex][i].time === gaps[sex][i - 1].time)
          gaps[sex][i].place = gaps[sex][i - 1].place;
      }
    }

    const avgAll = average(cur) ?? 0;
    const numbers: YearNumbers = {
      year,
      edition: editions,
      previousYear,
      participants: {
        total: cur.length,
        bySex: { M: men.length, F: women.length },
        previous: previous ? previous.participants.total : null,
        womenPercent: percent(women.length, cur.length),
      },
      newcomers: {
        total: newcomerRows.length,
        bySex: count(newcomerRows),
        previous: previous ? previous.newcomers.total : null,
      },
      personalRecords: {
        total: prEvents.length,
        bySex: {
          M: prRows.filter((row) => runnerSex(row.runnerId) === "M").length,
          F: prRows.filter((row) => runnerSex(row.runnerId) === "F").length,
        },
        withoutFirstStarts: prEvents.filter((event) => event.previous !== null).length,
        previous: previous ? previous.personalRecords.total : null,
      },
      averageTime: {
        all: avgAll,
        bySex: { M: average(men), F: average(women) },
        previous: previous ? previous.averageTime.all : null,
        previousBySex: previous ? previous.averageTime.bySex : null,
      },
      courseRecords: {
        broken: SEXES.filter((sex) => brokenInYear[sex]).length,
        bySex: {
          M: null,
          F: null,
        },
      },
      ageRecords,
      allEditions,
      veterans,
      youngest,
      oldest,
      clubs: {
        clubs: clubRows.length,
        inLargeClubs,
        percent: percent(inLargeClubs, cur.length),
      },
      charts: {
        histogram: [...histogram.entries()].map(([from, bySex]) => ({ from, bySex })),
        pyramid: [...pyramid.entries()].map(([from, bySex]) => ({ from, bySex })),
        topClubs: clubRows
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "cs"))
          .slice(0, TOP_CLUBS),
        returning,
        ageGroups,
        gaps,
      },
    };
    for (const sex of SEXES) {
      const record = recordYears[sex];
      numbers.courseRecords.bySex[sex] = Number.isFinite(record.time)
        ? {
            time: record.time,
            years: [...new Set(record.rows.map((row) => row.year))].sort((a, b) => a - b),
            holders: [...new Set(record.rows.map((row) => row.runnerName || nameOf(row.runnerId)))],
            brokenInYear: brokenInYear[sex],
          }
        : null;
    }
    out.push(numbers);
    series.push({
      year,
      total: cur.length,
      bySex: { M: men.length, F: women.length },
      average: avgAll,
    });
    previous = numbers;
  });

  return {
    firstYear: years[0] ?? 0,
    lastYear: years.at(-1) ?? 0,
    series,
    years: out,
  };
}

/** Přehled jednoho ročníku; null, když ročník nemá výsledky. */
export function yearNumbersOf(all: YearInNumbers, year: number): YearNumbers | null {
  return all.years.find((entry) => entry.year === year) ?? null;
}

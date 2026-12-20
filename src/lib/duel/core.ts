/**
 * Souboj dvou běžců (`/bezec/[id]/souboj/[id2]`) – čisté výpočty bez DB.
 *
 * Trať je ve všech ročnících stejná, proto se časy porovnávají napříč ročníky a osobní rekord
 * se počítá přes všechny ročníky. Pořadí se nikdy nepočítá společně pro muže a ženy: každý
 * výsledek nese místo v rámci svého pohlaví (podle 5. znaku ID) a v rámci své kategorie.
 */
import { runnerBirthYear, runnerSex } from "@/lib/stats/core";

export type DuelRankRow = Readonly<{
  runnerId: string;
  year: number;
  categoryId: string;
  time: number;
}>;

/**
 * "<rok>:<id běžce>" → [místo v rámci pohlaví, počet klasifikovaných toho pohlaví,
 * místo v kategorii, počet klasifikovaných v kategorii]. Shodný čas = stejné místo (1, 1, 3).
 */
export type DuelRankIndex = Record<string, [number, number, number, number]>;

export function rankKey(year: number, runnerId: string): string {
  return `${year}:${runnerId}`;
}

function rankGroups(
  rows: readonly DuelRankRow[],
  key: (row: DuelRankRow) => string,
): Map<string, DuelRankRow[]> {
  const groups = new Map<string, DuelRankRow[]>();
  for (const row of rows) {
    const id = key(row);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

/** Místa ve skupině (shodný čas = stejné místo, další místo se přeskočí). */
function places(group: readonly DuelRankRow[]): Map<string, number> {
  const sorted = [...group].sort((a, b) => a.time - b.time);
  const out = new Map<string, number>();
  let rank = 1;
  sorted.forEach((row, index) => {
    if (index > 0 && row.time !== sorted[index - 1].time) rank = index + 1;
    if (!out.has(row.runnerId)) out.set(row.runnerId, rank);
  });
  return out;
}

export function computeDuelRankIndex(rows: readonly DuelRankRow[]): DuelRankIndex {
  const index: DuelRankIndex = {};
  const entry = (year: number, runnerId: string) =>
    (index[rankKey(year, runnerId)] ??= [0, 0, 0, 0]);
  for (const group of rankGroups(
    rows,
    (row) => `${row.year}:${runnerSex(row.runnerId)}`,
  ).values()) {
    for (const [runnerId, place] of places(group)) {
      const e = entry(group[0].year, runnerId);
      e[0] = place;
      e[1] = group.length;
    }
  }
  for (const group of rankGroups(rows, (row) => `${row.year}:${row.categoryId}`).values()) {
    for (const [runnerId, place] of places(group)) {
      const e = entry(group[0].year, runnerId);
      e[2] = place;
      e[3] = group.length;
    }
  }
  return index;
}

export type DuelResult = Readonly<{
  year: number;
  time: number;
  categoryId: string;
  categoryName: string;
  /** Klub výsledku (kanonické id, "" = bez klubu), jeho název v ročníku a slug profilu. */
  clubKey: string;
  clubName: string;
  clubSlug: string | null;
}>;

export type DuelDnf = Readonly<{ year: number; categoryName: string }>;

export type DuelSideInput = Readonly<{
  id: string;
  name: string;
  results: readonly DuelResult[];
  dnf?: readonly DuelDnf[];
}>;

export type DuelEntry = DuelResult & {
  age: number;
  sexPlace: number;
  sexCount: number;
  categoryPlace: number;
  categoryCount: number;
};

export type DuelSide = "a" | "b";
export type DuelWinner = DuelSide | "tie";

export type DuelYearRow = {
  year: number;
  a: DuelEntry | null;
  b: DuelEntry | null;
  aDnf: DuelDnf | null;
  bDnf: DuelDnf | null;
  /** Čas A − čas B ve společném ročníku (záporné = rychlejší A), jinak null. */
  diff: number | null;
};

export type DuelSummary = {
  id: string;
  name: string;
  sex: "M" | "F";
  birthYear: number;
  starts: number;
  first: number;
  last: number;
  pb: number;
  /** První ročník s osobním rekordem. */
  pbYear: number;
  average: number;
  /** Umístění na bedně (1.–3.) v kategorii a z toho výhry. */
  categoryPodiums: number;
  categoryWins: number;
};

export type DuelGap = { year: number; diff: number; winner: DuelWinner };

export type DuelSameAge = {
  age: number;
  aYear: number;
  aTime: number;
  bYear: number;
  bTime: number;
  /** Čas A − čas B (záporné = rychlejší A). */
  diff: number;
};

export type DuelScore = { a: number; b: number; ties: number };

/**
 * Celkový čas obou běžců přes víc porovnání (společné ročníky nebo stejný věk).
 * `diff` = aTime − bTime (záporné = rychlejší A).
 */
export type DuelTotal = {
  aTime: number;
  bTime: number;
  diff: number;
  winner: DuelWinner;
  count: number;
};

export type Duel = {
  a: DuelSummary;
  b: DuelSummary;
  /** Všechny ročníky, ve kterých běžel aspoň jeden z nich, vzestupně. */
  rows: DuelYearRow[];
  /** Ročníky, kde mají oba čas, vzestupně. */
  common: number[];
  score: DuelScore;
  lastCommon: DuelGap | null;
  closest: DuelGap | null;
  biggest: DuelGap | null;
  sameAge: DuelSameAge[];
  sameAgeScore: DuelScore;
  /** Součet časů ve společných ročnících; null při méně než 2 společných ročnících. */
  commonTotal: DuelTotal | null;
  /** Součet časů ve stejném věku; null při méně než 2 shodných věcích. */
  sameAgeTotal: DuelTotal | null;
};

export function winnerOf(diff: number): DuelWinner {
  return diff < 0 ? "a" : diff > 0 ? "b" : "tie";
}

function entries(side: DuelSideInput, ranks: DuelRankIndex): Map<number, DuelEntry> {
  const birthYear = runnerBirthYear(side.id);
  const out = new Map<number, DuelEntry>();
  for (const result of side.results) {
    const rank = ranks[rankKey(result.year, side.id)] ?? [0, 0, 0, 0];
    out.set(result.year, {
      ...result,
      age: result.year - birthYear,
      sexPlace: rank[0],
      sexCount: rank[1],
      categoryPlace: rank[2],
      categoryCount: rank[3],
    });
  }
  return out;
}

function summarize(side: DuelSideInput, byYear: Map<number, DuelEntry>): DuelSummary {
  const list = [...byYear.values()].sort((x, y) => x.year - y.year);
  const pb = Math.min(...list.map((row) => row.time));
  return {
    id: side.id,
    name: side.name,
    sex: runnerSex(side.id),
    birthYear: runnerBirthYear(side.id),
    starts: list.length,
    first: list[0].year,
    last: list[list.length - 1].year,
    pb,
    pbYear: list.find((row) => row.time === pb)!.year,
    average: Math.round(list.reduce((sum, row) => sum + row.time, 0) / list.length),
    categoryPodiums: list.filter((row) => row.categoryPlace >= 1 && row.categoryPlace <= 3).length,
    categoryWins: list.filter((row) => row.categoryPlace === 1).length,
  };
}

/** Celkový čas; zobrazuje se až od 2 porovnání (u jednoho je shodný s tím rozdílem). */
function totalOf(pairs: readonly (readonly [number, number])[]): DuelTotal | null {
  if (pairs.length < 2) return null;
  const aTime = pairs.reduce((sum, [a]) => sum + a, 0);
  const bTime = pairs.reduce((sum, [, b]) => sum + b, 0);
  const diff = aTime - bTime;
  return { aTime, bTime, diff, winner: winnerOf(diff), count: pairs.length };
}

/**
 * Součet nebo rozdíl časů přes víc běhů: pod hodinu M:SS jako `formatRaceTime`,
 * od hodiny H:MM:SS (např. 21000 → "5:50:00", 3912 → "1:05:12").
 */
export function formatDuelTotalTime(seconds: number): string {
  const total = Math.abs(Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ss = String(secs).padStart(2, "0");
  if (hours === 0) return `${minutes}:${ss}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
}

function scoreOf(diffs: readonly number[]): DuelScore {
  return {
    a: diffs.filter((d) => d < 0).length,
    b: diffs.filter((d) => d > 0).length,
    ties: diffs.filter((d) => d === 0).length,
  };
}

/**
 * Souboj dvou běžců. Oba musí mít aspoň jeden výsledek (stránka jinak vrací 404).
 * DNF se do společných ročníků ani skóre nepočítá, v tabulce je jen poznámka.
 */
export function computeDuel(
  aInput: DuelSideInput,
  bInput: DuelSideInput,
  ranks: DuelRankIndex,
): Duel {
  const aByYear = entries(aInput, ranks);
  const bByYear = entries(bInput, ranks);
  const aDnf = new Map((aInput.dnf ?? []).map((row) => [row.year, row]));
  const bDnf = new Map((bInput.dnf ?? []).map((row) => [row.year, row]));
  const years = [
    ...new Set([...aByYear.keys(), ...bByYear.keys(), ...aDnf.keys(), ...bDnf.keys()]),
  ].sort((x, y) => x - y);
  const rows: DuelYearRow[] = years.map((year) => {
    const a = aByYear.get(year) ?? null;
    const b = bByYear.get(year) ?? null;
    return {
      year,
      a,
      b,
      aDnf: a ? null : (aDnf.get(year) ?? null),
      bDnf: b ? null : (bDnf.get(year) ?? null),
      diff: a && b ? a.time - b.time : null,
    };
  });
  const commonRows = rows.filter((row) => row.diff !== null);
  const gaps: DuelGap[] = commonRows.map((row) => ({
    year: row.year,
    diff: row.diff!,
    winner: winnerOf(row.diff!),
  }));
  const pick = (better: (x: DuelGap, y: DuelGap) => boolean) =>
    gaps.reduce<DuelGap | null>((best, gap) => (!best || better(gap, best) ? gap : best), null);

  const aAges = new Map([...aByYear.values()].map((row) => [row.age, row]));
  const sameAge: DuelSameAge[] = [];
  for (const bRow of [...bByYear.values()].sort((x, y) => x.age - y.age)) {
    const aRow = aAges.get(bRow.age);
    if (!aRow) continue;
    sameAge.push({
      age: bRow.age,
      aYear: aRow.year,
      aTime: aRow.time,
      bYear: bRow.year,
      bTime: bRow.time,
      diff: aRow.time - bRow.time,
    });
  }

  return {
    a: summarize(aInput, aByYear),
    b: summarize(bInput, bByYear),
    rows,
    common: commonRows.map((row) => row.year),
    score: scoreOf(gaps.map((gap) => gap.diff)),
    lastCommon: gaps.at(-1) ?? null,
    // Při shodě rozdílu vyhrává dřívější ročník.
    closest: pick((x, y) => Math.abs(x.diff) < Math.abs(y.diff)),
    biggest: pick((x, y) => Math.abs(x.diff) > Math.abs(y.diff)),
    sameAge,
    sameAgeScore: scoreOf(sameAge.map((row) => row.diff)),
    // commonRows mají čas obou, DNF ani chybějící start se nepočítá.
    commonTotal: totalOf(commonRows.map((row) => [row.a!.time, row.b!.time] as const)),
    sameAgeTotal: totalOf(sameAge.map((row) => [row.aTime, row.bTime] as const)),
  };
}

/** "1998–2013", pro jediný ročník jen "2005". */
export function yearSpan(first: number, last: number): string {
  return first === last ? String(first) : `${first}–${last}`;
}

/** Platné ID běžce v URL souboje: 8 číslic. */
export function isDuelRunnerId(value: string): boolean {
  return /^\d{8}$/.test(value);
}

/** Kanonické pořadí dvojice (menší ID první), aby A vs B i B vs A sdílely jednu položku v cache. */
export function canonicalDuelPair(
  aId: string,
  bId: string,
): { first: string; second: string; swapped: boolean } {
  return aId <= bId
    ? { first: aId, second: bId, swapped: false }
    : { first: bId, second: aId, swapped: true };
}

function flipWinner(winner: DuelWinner): DuelWinner {
  return winner === "a" ? "b" : winner === "b" ? "a" : "tie";
}

function negateDiff(diff: number): number {
  return diff === 0 ? 0 : -diff;
}

function swapGap(gap: DuelGap | null): DuelGap | null {
  return gap
    ? { year: gap.year, diff: negateDiff(gap.diff), winner: flipWinner(gap.winner) }
    : null;
}

function swapTotal(total: DuelTotal | null): DuelTotal | null {
  return total
    ? {
        aTime: total.bTime,
        bTime: total.aTime,
        diff: negateDiff(total.diff),
        winner: flipWinner(total.winner),
        count: total.count,
      }
    : null;
}

/** Prohození stran A a B bez nového výpočtu z DB/žebříčku (ekvivalentní computeDuel(b, a, ranks)). */
export function swapDuel(duel: Duel): Duel {
  return {
    a: duel.b,
    b: duel.a,
    rows: duel.rows.map((row) => ({
      year: row.year,
      a: row.b,
      b: row.a,
      aDnf: row.bDnf,
      bDnf: row.aDnf,
      diff: row.diff === null ? null : negateDiff(row.diff),
    })),
    common: duel.common,
    score: { a: duel.score.b, b: duel.score.a, ties: duel.score.ties },
    lastCommon: swapGap(duel.lastCommon),
    closest: swapGap(duel.closest),
    biggest: swapGap(duel.biggest),
    sameAge: duel.sameAge.map((row) => ({
      age: row.age,
      aYear: row.bYear,
      aTime: row.bTime,
      bYear: row.aYear,
      bTime: row.aTime,
      diff: negateDiff(row.diff),
    })),
    sameAgeScore: {
      a: duel.sameAgeScore.b,
      b: duel.sameAgeScore.a,
      ties: duel.sameAgeScore.ties,
    },
    commonTotal: swapTotal(duel.commonTotal),
    sameAgeTotal: swapTotal(duel.sameAgeTotal),
  };
}

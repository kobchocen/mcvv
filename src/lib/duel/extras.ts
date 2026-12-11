/**
 * Doplňky souboje (Z1–Z9, Z11) – čisté funkce nad výsledkem `computeDuel`, bez DB.
 * Umístění se bere vždy v rámci pohlaví; muži a ženy se nikdy neřadí dohromady.
 */
import type { Duel, DuelSide, DuelYearRow } from "./core";

export type DuelStreaks = {
  longest: Record<DuelSide, number>;
  /** Kdo vyhrál posledních N společných ročníků v řadě (remíza sérii přeruší). */
  current: { side: DuelSide; length: number } | null;
};

function commonRows(duel: Duel): DuelYearRow[] {
  return duel.rows.filter((row) => row.a && row.b && row.diff !== null);
}

function rowWinner(row: DuelYearRow): DuelSide | null {
  if (row.diff === null || row.diff === 0) return null;
  return row.diff < 0 ? "a" : "b";
}

/** Z1 – nejdelší a aktuální série výher ve společných ročnících. */
export function duelStreaks(duel: Duel): DuelStreaks {
  const longest = { a: 0, b: 0 };
  let side: DuelSide | null = null;
  let length = 0;
  for (const row of commonRows(duel)) {
    const winner = rowWinner(row);
    if (winner && winner === side) length += 1;
    else {
      side = winner;
      length = winner ? 1 : 0;
    }
    if (side) longest[side] = Math.max(longest[side], length);
  }
  return { longest, current: side && length > 0 ? { side, length } : null };
}

/** Z2 – průměrný rozdíl A − B ve společných ročnících (záporný = A rychlejší). */
export function averageDiff(duel: Duel): number | null {
  const rows = commonRows(duel);
  if (rows.length === 0) return null;
  return Math.round(rows.reduce((sum, row) => sum + (row.diff ?? 0), 0) / rows.length);
}

export type ScorePoint = { year: number; a: number; b: number };

/** Z3 – průběžné skóre po společných ročnících a ročníky, kdy se vedení otočilo. */
export function scoreEvolution(duel: Duel): { points: ScorePoint[]; leadChanges: number[] } {
  const points: ScorePoint[] = [];
  const leadChanges: number[] = [];
  let a = 0;
  let b = 0;
  let leader: DuelSide | null = null;
  for (const row of commonRows(duel)) {
    const winner = rowWinner(row);
    if (winner === "a") a += 1;
    if (winner === "b") b += 1;
    points.push({ year: row.year, a, b });
    const now: DuelSide | null = a > b ? "a" : b > a ? "b" : null;
    if (now && leader && now !== leader) leadChanges.push(row.year);
    if (now) leader = now;
  }
  return { points, leadChanges };
}

export type BestSexPlace = { place: number; count: number; year: number } | null;

/** Z4 – nejlepší umístění v rámci vlastního pohlaví (nejstarší ročník při shodě). */
export function bestSexPlace(duel: Duel, side: DuelSide): BestSexPlace {
  let best: BestSexPlace = null;
  for (const row of duel.rows) {
    const entry = row[side];
    if (entry && entry.sexPlace > 0 && (!best || entry.sexPlace < best.place)) {
      best = { place: entry.sexPlace, count: entry.sexCount, year: row.year };
    }
  }
  return best;
}

export type ClubSpan = { name: string; slug: string | null; first: number; last: number };

/** Z5 – kluby běžce v průběhu let (souvislé úseky stejného klubu). */
export function clubSpans(duel: Duel, side: DuelSide): ClubSpan[] {
  const spans: (ClubSpan & { key: string })[] = [];
  for (const row of duel.rows) {
    const entry = row[side];
    if (!entry || !entry.clubName) continue;
    const prev = spans.at(-1);
    if (prev && prev.key === entry.clubKey) prev.last = row.year;
    else
      spans.push({
        key: entry.clubKey,
        name: entry.clubName,
        slug: entry.clubSlug,
        first: row.year,
        last: row.year,
      });
  }
  return spans.map((span) => ({
    name: span.name,
    slug: span.slug,
    first: span.first,
    last: span.last,
  }));
}

/** Z5 – společné ročníky, kdy oba běželi za stejný klub. */
export function sameClubYears(duel: Duel): number[] {
  return duel.rows
    .filter((row) => row.a && row.b && row.a.clubName && row.a.clubKey === row.b.clubKey)
    .map((row) => row.year);
}

/** Z6 – souboj generací: rozdíl ročníků narození aspoň 20 let. */
export const GENERATION_GAP = 20;
export function generationGap(duel: Duel): number | null {
  const gap = Math.abs(duel.a.birthYear - duel.b.birthYear);
  return gap >= GENERATION_GAP ? gap : null;
}

/** Z7 – kolikrát běžec zlepšil traťový (kategorie bez věku) a věkový rekord. */
export function recordCounts(
  setters: Record<number, Record<string, string[]>>,
  categoryAge: ReadonlyMap<string, number>,
  runnerId: string,
): { course: number; age: number } {
  const out = { course: 0, age: 0 };
  for (const byRunner of Object.values(setters)) {
    for (const categoryId of byRunner[runnerId] ?? []) {
      if ((categoryAge.get(categoryId) ?? 0) > 0) out.age += 1;
      else out.course += 1;
    }
  }
  return out;
}

/** Z8 – směrodatná odchylka časů (s), od dvou startů. */
export function timeStdDev(duel: Duel, side: DuelSide): number | null {
  const times = duel.rows.flatMap((row) => (row[side] ? [row[side].time] : []));
  if (times.length < 2) return null;
  const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
  return Math.round(Math.sqrt(times.reduce((sum, t) => sum + (t - mean) ** 2, 0) / times.length));
}

/** Z9 – největší zlepšení mezi dvěma po sobě jdoucími starty běžce. */
export function biggestImprovement(
  duel: Duel,
  side: DuelSide,
): { from: number; to: number; gain: number } | null {
  let best: { from: number; to: number; gain: number } | null = null;
  let prev: { year: number; time: number } | null = null;
  for (const row of duel.rows) {
    const entry = row[side];
    if (!entry) continue;
    if (prev && prev.time - entry.time > (best?.gain ?? 0)) {
      best = { from: prev.year, to: row.year, gain: prev.time - entry.time };
    }
    prev = { year: row.year, time: entry.time };
  }
  return best;
}

export type RivalRow = readonly [runnerId: string, year: number, time: number];
export type Rival = { id: string; common: number; wins: number; losses: number; meanGap: number };

/**
 * Z11 – nejčastější soupeři: nejvíc společných ročníků, při shodě menší průměrný rozdíl časů
 * a pak menší ID. Pohlaví se neomezuje (soupeřem může být kdokoli).
 */
export function topRivals(rows: readonly RivalRow[], runnerId: string, limit = 3): Rival[] {
  const own = new Map<number, number>();
  for (const [id, year, time] of rows) if (id === runnerId && time > 0) own.set(year, time);
  const acc = new Map<string, { common: number; wins: number; losses: number; gap: number }>();
  for (const [id, year, time] of rows) {
    const mine = own.get(year);
    if (id === runnerId || mine === undefined || time <= 0) continue;
    const item = acc.get(id) ?? { common: 0, wins: 0, losses: 0, gap: 0 };
    item.common += 1;
    if (mine < time) item.wins += 1;
    if (mine > time) item.losses += 1;
    item.gap += Math.abs(mine - time);
    acc.set(id, item);
  }
  return [...acc.entries()]
    .map(([id, item]) => ({
      id,
      common: item.common,
      wins: item.wins,
      losses: item.losses,
      meanGap: item.gap / item.common,
    }))
    .sort((x, y) => y.common - x.common || x.meanGap - y.meanGap || x.id.localeCompare(y.id))
    .slice(0, limit);
}

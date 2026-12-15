/**
 * Virtuální mezičasy pro řazení v live výsledcích.
 *
 * Závodník, který má cílový čas, ale nemá mezičas na bodu X (typicky pořadatelé zapsaní
 * ručně jen s cílem), se v pořadí na bodu X choval jako by měl mezičas 0 – a hlavně:
 * běžci na trati se nad doběhlého bez mezičasu nedokázali zařadit (beats vrací false,
 * když soupeř na společném bodu čas nemá), takže pořadatelé zabírali první příčky.
 *
 * Virtuální mezičas = cílový čas × poměr (mezičas X / cíl). Poměr se určuje pro každý bod
 * zvlášť:
 *  1. bod s historií (≥ MIN_HISTORY párů v ročnících, kde bod existuje, včetně aktuálního):
 *     medián přes všechny takové ročníky;
 *  2. bod bez historie (nové body 2026): medián z aktuálního ročníku, pokud má ≥ MIN_CURRENT
 *     párů;
 *  3. jinak interpolace mezi známými poměry podle polohy bodu na trati (start 0 → 0,
 *     M1, M2, …, cíl → 1); bez polohy podíl vzdálenosti, případně konstanta.
 * Ročník bez daného bodu se do jeho mediánu nepočítá. Virtuální mezičas se nikdy nezapisuje
 * do DB, počítá se jen v paměti a ukládá se do polí vm1/vm2/vm3, která slouží jen řazení
 * a pořadí na bodu. Zobrazený čas zůstává „–“.
 */

export type SplitRow = { year: number; bib: number; split: string; time: number };
export type StationPos = { code: string; position?: number | null };

export const FINISH = "9";
/** Bod má historii, když je aspoň tolik párů (bod i cíl). */
export const MIN_HISTORY = 5;
/** Bod bez historie: medián z aktuálního ročníku od tolika párů. */
export const MIN_CURRENT = 10;
/** Délka trati ve stovkách metrů (4,3 km). */
export const COURSE_POSITION = 43;
/** Legacy mezičasy (do 2025): kód 1 = 1,3 km, kód 3 = 2,7 km. */
export const LEGACY_POSITIONS: Readonly<Record<string, number>> = { "1": 13, "3": 27 };
/** Záloha, když není známa poloha bodu ani historie: výchozí M1 (1,3 km), M2 (2,7 km). */
export const DEFAULT_SLOT_RATIOS: readonly number[] = [
  13 / COURSE_POSITION,
  27 / COURSE_POSITION,
  37 / COURSE_POSITION,
];
const SHADOW_YEAR_FLOOR = 9000;

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Legacy ročník = nemá žádný kód mezičasu mimo 1, 3 (a cíl). V legacy datech je kód 1 = 1,3 km
 * a 3 = 2,7 km; od 2026 jsou kódy podle nastavení stanovišť (2 = 1,3 km, 4 = 2,7 km, …).
 */
export function isLegacyYear(codes: ReadonlySet<string>): boolean {
  for (const c of codes) if (c !== "1" && c !== "3" && c !== FINISH) return false;
  return true;
}

/** Poloha kódu v daném ročníku (stovky metrů), nebo null. */
export function positionOfCode(
  code: string,
  legacy: boolean,
  stations: readonly StationPos[],
): number | null {
  if (code === FINISH) return COURSE_POSITION;
  if (legacy) return LEGACY_POSITIONS[code] ?? null;
  const s = stations.find((x) => x.code === code);
  return s?.position ?? null;
}

/** Kód splitu, který v daném ročníku odpovídá poloze (null = bod v ročníku není). */
export function codeAtPosition(
  position: number,
  codes: ReadonlySet<string>,
  stations: readonly StationPos[],
): string | null {
  const legacy = isLegacyYear(codes);
  for (const c of codes) {
    if (c === FINISH) continue;
    if (positionOfCode(c, legacy, stations) === position) return c;
  }
  return null;
}

type Pairs = Map<string, number>; // bib -> time
function byYearBib(rows: readonly SplitRow[]) {
  const years = new Map<number, Map<number, Pairs>>();
  for (const r of rows) {
    if (r.year >= SHADOW_YEAR_FLOOR || r.time <= 0) continue;
    const y = years.get(r.year) ?? new Map<number, Pairs>();
    const b = y.get(r.bib) ?? new Map<string, number>();
    b.set(r.split, r.time);
    y.set(r.bib, b);
    years.set(r.year, y);
  }
  return years;
}

/** Poměry bod/cíl pro polohu, zvlášť všechny ročníky a aktuální ročník. */
export function ratiosAtPosition(
  rows: readonly SplitRow[],
  position: number,
  stations: readonly StationPos[],
  currentYear: number,
): { all: number[]; past: number[]; current: number[] } {
  const years = byYearBib(rows);
  const all: number[] = [];
  const past: number[] = [];
  const current: number[] = [];
  for (const [year, bibs] of years) {
    const codes = new Set<string>();
    for (const b of bibs.values()) for (const c of b.keys()) codes.add(c);
    const code = codeAtPosition(position, codes, stations);
    if (!code) continue;
    for (const b of bibs.values()) {
      const t = b.get(code);
      const f = b.get(FINISH);
      if (t == null || f == null || t >= f) continue;
      const ratio = t / f;
      all.push(ratio);
      if (year === currentYear) current.push(ratio);
      else past.push(ratio);
    }
  }
  return { all, past, current };
}

export type RatioSource = "history" | "current" | "interpolated" | "distance" | "default";
export type PointRatio = { ratio: number; source: RatioSource };

/**
 * Poměry pro veřejné body (v pořadí M1, M2, M3) podle jejich poloh.
 */
export function pointRatios(
  rows: readonly SplitRow[],
  points: readonly StationPos[],
  stations: readonly StationPos[],
  currentYear: number,
): PointRatio[] {
  const stats = points.map((p) =>
    p.position != null
      ? ratiosAtPosition(rows, p.position, stations, currentYear)
      : { all: [], past: [], current: [] },
  );
  // známé kotvy pro interpolaci: body s historií
  const anchors: { pos: number; ratio: number }[] = [{ pos: 0, ratio: 0 }];
  points.forEach((p, i) => {
    if (p.position != null && stats[i].past.length >= MIN_HISTORY) {
      const m = median(stats[i].all);
      if (m != null) anchors.push({ pos: p.position, ratio: m });
    }
  });
  anchors.push({ pos: COURSE_POSITION, ratio: 1 });
  anchors.sort((a, b) => a.pos - b.pos);

  return points.map((p, i): PointRatio => {
    const s = stats[i];
    if (s.past.length >= MIN_HISTORY) return { ratio: median(s.all) as number, source: "history" };
    if (s.current.length >= MIN_CURRENT)
      return { ratio: median(s.current) as number, source: "current" };
    if (p.position != null) {
      const pos = p.position;
      let lo = anchors[0];
      let hi = anchors[anchors.length - 1];
      for (const a of anchors) {
        if (a.pos <= pos) lo = a;
        if (a.pos >= pos) {
          hi = a;
          break;
        }
      }
      if (hi.pos === lo.pos) return { ratio: lo.ratio, source: "interpolated" };
      const ratio = lo.ratio + ((hi.ratio - lo.ratio) * (pos - lo.pos)) / (hi.pos - lo.pos);
      const known = anchors.length > 2;
      return { ratio, source: known ? "interpolated" : "distance" };
    }
    return { ratio: DEFAULT_SLOT_RATIOS[i] ?? 0.5, source: "default" };
  });
}

type Ranked = {
  m1: number | null;
  m2: number | null;
  m3?: number | null;
  fin: number | null;
  vm1?: number | null;
  vm2?: number | null;
  vm3?: number | null;
};

const VKEY = { m1: "vm1", m2: "vm2", m3: "vm3" } as const;

/**
 * Doplní vm1/vm2/vm3: jen když má závodník cíl a daný mezičas nemá. Nic jiného nemění.
 */
export function attachVirtualSplits<T extends Ranked>(
  runners: readonly T[],
  ratios: readonly (number | null)[],
): T[] {
  const keys = ["m1", "m2", "m3"] as const;
  return runners.map((r) => {
    if (r.fin == null || r.fin <= 0) return r;
    const out: T = { ...r };
    keys.forEach((k, i) => {
      if (k === "m3" && r.m3 === undefined) return;
      const ratio = ratios[i];
      if (ratio == null || r[k] != null) return;
      (out as Ranked)[VKEY[k]] = Math.round(r.fin! * ratio);
    });
    return out;
  });
}

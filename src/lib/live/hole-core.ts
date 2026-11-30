/**
 * Díry na mezičasech (MD-62 / MD-61): razítko bez čísla na kontrole a kandidáti, komu průchod
 * patří. Čisté funkce bez DB – sdílí je modal kandidátů (B8) i jednoznačný návrh (B9).
 *
 * Časy jsou závodní sekundy od individuálního startu (jako `mcvv_split.time`). Čas díry pro
 * kandidáta = okamžik razítka − jeho plánovaný start.
 */
import { MAX_RACE_SECONDS } from "./ingest-core";
import { byPosition, FINISH_SPLIT, type Station } from "./stations";

/** Pseudo-kód startu v trase (před první kontrolou, čas 0). */
export const START_POINT = "start";
/** Kolik kandidátů ukazuje modal. */
export const HOLE_CANDIDATES_MAX = 5;
/** Tolerance (s) vůči sousedním průchodům – hodiny zařízení nejsou přesné na sekundu. */
export const HOLE_BOUND_TOLERANCE_S = 5;
/** Okno (s) kolem díry, ve kterém se hledají podobná zapsaná čísla. */
export const HOLE_NEIGHBOR_WINDOW_S = 90;
/** Váha „někdo mimo seznam“ při převodu skóre na procenta. */
export const HOLE_UNKNOWN_MASS = 0.25;

export type HoleRunner = {
  bib: number;
  name: string;
  /** Plánovaný start čísla (ms epoch). */
  startMs: number;
  /** Má záznam startu (evidence startu). */
  started: boolean;
};

export type HoleSplit = { bib: number; split: string; time: number };

export type HolePassage = { point: string; time: number };

export type BibSimilarity = "swap" | "digit";

export type HoleCandidate = {
  bib: number;
  name: string;
  /** Čas díry pro tohoto závodníka (s od jeho startu). */
  holeTime: number;
  /** Očekávaný čas na kontrole (s), null = nejde odhadnout. */
  expected: number | null;
  /** |čas díry − očekávaný| (s). */
  deviation: number | null;
  before: HolePassage | null;
  after: HolePassage | null;
  /** Má předchozí bod (nebo start u první kontroly) i následující bod / cíl. */
  bracketed: boolean;
  /** Podobné číslo zapsané na téže kontrole kolem díry (přehozené číslice / jedna číslice). */
  similarTo: { bib: number; kind: BibSimilarity } | null;
  score: number;
  /** 0–100, součet přes kandidáty < 100 (zbytek = někdo mimo seznam). */
  percent: number;
};

export type HoleAnalysis = {
  /** Kandidáti podle skóre (všichni, ořez dělá volající). */
  candidates: HoleCandidate[];
  /** Kolik závodníků bez průchodu má předchozí i následující bod (bez ohledu na čas). */
  bracketedCount: number;
};

/** Trasa: kontroly podle pozice a cíl. */
export function holeRoute(stations: readonly Station[]): string[] {
  return [...byPosition(stations).map((s) => s.code), FINISH_SPLIT];
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Medián kumulovaného času na každém bodu trasy (start = 0). */
export function medianTimes(route: readonly string[], splits: readonly HoleSplit[]) {
  const byPoint = new Map<string, number[]>();
  for (const s of splits) {
    if (!route.includes(s.split)) continue;
    const list = byPoint.get(s.split) ?? [];
    list.push(s.time);
    byPoint.set(s.split, list);
  }
  const out = new Map<string, number>([[START_POINT, 0]]);
  for (const code of route) {
    const m = median(byPoint.get(code) ?? []);
    if (m !== null) out.set(code, m);
  }
  return out;
}

/**
 * Podobnost dvou čísel: přehozené sousední číslice (123 ↔ 132) nebo jedna jiná číslice
 * (123 ↔ 128) při stejné délce. Jinak null.
 */
export function bibSimilarity(a: number, b: number): BibSimilarity | null {
  if (a === b) return null;
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return null;
  const diff: number[] = [];
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) diff.push(i);
  if (diff.length === 1) return "digit";
  if (
    diff.length === 2 &&
    diff[1] === diff[0] + 1 &&
    x[diff[0]] === y[diff[1]] &&
    x[diff[1]] === y[diff[0]]
  ) {
    return "swap";
  }
  return null;
}

const SIMILARITY_BONUS: Record<BibSimilarity, number> = { swap: 0.6, digit: 0.3 };

/**
 * Čísla zapsaná na téže kontrole v okně kolem díry (podle okamžiku průchodu = start + čas).
 */
export function neighborBibs(
  splits: readonly HoleSplit[],
  point: string,
  punchedAt: number,
  startMs: ReadonlyMap<number, number>,
  windowS = HOLE_NEIGHBOR_WINDOW_S,
): number[] {
  const out: number[] = [];
  for (const s of splits) {
    if (s.split !== point) continue;
    const start = startMs.get(s.bib);
    if (start === undefined) continue;
    if (Math.abs(start + s.time * 1000 - punchedAt) <= windowS * 1000) out.push(s.bib);
  }
  return out;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Očekávaný čas na kontrole `point` z nejbližšího známého bodu před ní a po ní:
 * - oba známé → interpolace podle podílu mediánů úseků (rychlost závodníka je v jeho časech);
 * - jen předchozí → jeho čas + medián úseku × rychlost závodníka (čas / medián na tom bodu);
 * - jen následující → obdobně zpět.
 */
export function expectedTime(
  point: string,
  before: HolePassage | null,
  after: HolePassage | null,
  medians: ReadonlyMap<string, number>,
): number | null {
  const m = medians.get(point);
  if (m === undefined) {
    return before && after ? (before.time + after.time) / 2 : null;
  }
  const mb = before ? medians.get(before.point) : undefined;
  const ma = after ? medians.get(after.point) : undefined;
  if (before && after && mb !== undefined && ma !== undefined && ma > mb) {
    const f = clamp((m - mb) / (ma - mb), 0, 1);
    return before.time + f * (after.time - before.time);
  }
  if (before && mb !== undefined) {
    const speed = mb > 0 ? clamp(before.time / mb, 0.5, 2) : 1;
    return before.time + (m - mb) * speed;
  }
  if (after && ma !== undefined && ma > 0) {
    const speed = clamp(after.time / ma, 0.5, 2);
    return after.time - (ma - m) * speed;
  }
  return m;
}

/**
 * Kandidáti na díru: závodníci bez průchodu kontrolou `point`, kteří prošli předchozím bodem
 * (u první kontroly startem) nebo následujícím bodem nebo cílem. Vyřadí se ti, komu čas díry
 * nesedí do pořadí (před předchozím / po následujícím průchodu, před startem, nad limit).
 *
 * Skóre = Gauss podle odchylky od očekávaného času (σ = 12 % úseku, 15–180 s) × bonus za
 * oba sousední body × bonus za podobné číslo zapsané kolem díry.
 */
export function analyzeHole(input: {
  route: readonly string[];
  point: string;
  punchedAt: number;
  runners: readonly HoleRunner[];
  splits: readonly HoleSplit[];
  /** Čísla zapsaná na téže kontrole kolem díry (`neighborBibs`). */
  neighbors?: readonly number[];
}): HoleAnalysis {
  const { route, point, punchedAt } = input;
  const idx = route.indexOf(point);
  if (idx === -1 || point === FINISH_SPLIT) return { candidates: [], bracketedCount: 0 };
  const medians = medianTimes(route, input.splits);
  const times = new Map<number, Map<string, number>>();
  for (const s of input.splits) {
    const m = times.get(s.bib) ?? new Map<string, number>();
    m.set(s.split, s.time);
    times.set(s.bib, m);
  }
  const neighbors = input.neighbors ?? [];
  const prevCode = idx > 0 ? route[idx - 1] : START_POINT;
  const nextCode = route[idx + 1];
  const scored: HoleCandidate[] = [];
  let bracketedCount = 0;

  for (const runner of input.runners) {
    const got = times.get(runner.bib) ?? new Map<string, number>();
    if (got.has(point)) continue;
    const hasPrev = prevCode === START_POINT ? runner.started : got.has(prevCode);
    const hasNext = got.has(nextCode);
    const hasFinish = got.has(FINISH_SPLIT);
    if (!hasPrev && !hasNext && !hasFinish) continue;
    const bracketed = hasPrev && (hasNext || hasFinish);
    if (bracketed) bracketedCount += 1;

    let before: HolePassage | null = null;
    for (let i = idx - 1; i >= 0; i -= 1) {
      const t = got.get(route[i]);
      if (t !== undefined) {
        before = { point: route[i], time: t };
        break;
      }
    }
    if (!before && runner.started) before = { point: START_POINT, time: 0 };
    let after: HolePassage | null = null;
    for (let i = idx + 1; i < route.length; i += 1) {
      const t = got.get(route[i]);
      if (t !== undefined) {
        after = { point: route[i], time: t };
        break;
      }
    }

    const holeTime = Math.floor((punchedAt - runner.startMs) / 1000);
    if (holeTime < 0 || holeTime > MAX_RACE_SECONDS) continue;
    if (before && holeTime < before.time - HOLE_BOUND_TOLERANCE_S) continue;
    if (after && holeTime > after.time + HOLE_BOUND_TOLERANCE_S) continue;

    const expected = expectedTime(point, before, after, medians);
    const deviation = expected === null ? null : Math.abs(holeTime - expected);
    let timeScore = 0.3;
    if (expected !== null && deviation !== null) {
      const anchor = before?.time ?? after?.time ?? 0;
      const sigma = clamp(Math.abs(expected - anchor) * 0.12, 15, 180);
      timeScore = Math.exp(-0.5 * (deviation / sigma) ** 2);
    }
    let similarTo: HoleCandidate["similarTo"] = null;
    for (const other of neighbors) {
      const kind = bibSimilarity(runner.bib, other);
      if (kind && (!similarTo || SIMILARITY_BONUS[kind] > SIMILARITY_BONUS[similarTo.kind])) {
        similarTo = { bib: other, kind };
      }
    }
    const score =
      timeScore * (bracketed ? 1.2 : 1) * (1 + (similarTo ? SIMILARITY_BONUS[similarTo.kind] : 0));
    scored.push({
      bib: runner.bib,
      name: runner.name,
      holeTime,
      expected: expected === null ? null : Math.round(expected),
      deviation: deviation === null ? null : Math.round(deviation),
      before,
      after,
      bracketed,
      similarTo,
      score,
      percent: 0,
    });
  }

  const total = scored.reduce((sum, c) => sum + c.score, 0) + HOLE_UNKNOWN_MASS;
  for (const c of scored) c.percent = Math.round((100 * c.score) / total);
  scored.sort(
    (a, b) => b.score - a.score || (a.deviation ?? 1e9) - (b.deviation ?? 1e9) || a.bib - b.bib,
  );
  return { candidates: scored, bracketedCount };
}

/**
 * B9 (MD-61): jednoznačný případ – na kontrole je jediná otevřená díra, právě jeden závodník
 * nemá tuto kontrolu a má předchozí i následující bod (nebo cíl) a čas díry mu sedí do
 * intervalu. Jen návrh, přiřazuje vždy člověk.
 */
export function unambiguousSuggestion(
  openHolesAtPoint: number,
  analysis: HoleAnalysis,
): HoleCandidate | null {
  if (openHolesAtPoint !== 1 || analysis.bracketedCount !== 1) return null;
  const bracketed = analysis.candidates.filter((c) => c.bracketed);
  return bracketed.length === 1 ? bracketed[0] : null;
}

/** Poznámka díry `bib=…;entry=…;by=…` (přiřazení šéfem trati / doplnění čísla). */
export function parseHoleNote(note: string | null): { bib: number | null; entry: string | null } {
  const bib = /(?:^|;)bib=(\d{1,3})(?:;|$)/.exec(note ?? "");
  const entry = /(?:^|;)entry=([^;]+)/.exec(note ?? "");
  return { bib: bib ? Number(bib[1]) : null, entry: entry ? entry[1] : null };
}

/* ---------- auditní tabulka závodníků ---------- */

export type AuditCell = { time: number } | "hole" | null;
export type AuditStatus = "finished" | "skip" | "running" | "notStarted";

export type AuditRow = {
  bib: number;
  name: string;
  categoryId: string;
  startMs: number;
  started: boolean;
  /** Kód bodu → čas / díra (chybí, ale je zapsaný pozdější bod) / nic. */
  cells: Record<string, AuditCell>;
  status: AuditStatus;
  /** Poslední bod, kde se objevil (index v trase, −1 = nikde). */
  furthest: number;
};

export function auditRows(
  route: readonly string[],
  runners: readonly (HoleRunner & { categoryId: string })[],
  splits: readonly HoleSplit[],
): AuditRow[] {
  const times = new Map<number, Map<string, number>>();
  for (const s of splits) {
    const m = times.get(s.bib) ?? new Map<string, number>();
    m.set(s.split, s.time);
    times.set(s.bib, m);
  }
  return runners.map((runner) => {
    const got = times.get(runner.bib) ?? new Map<string, number>();
    let furthest = -1;
    route.forEach((code, i) => {
      if (got.has(code)) furthest = i;
    });
    const cells: Record<string, AuditCell> = {};
    let holes = 0;
    route.forEach((code, i) => {
      const t = got.get(code);
      if (t !== undefined) cells[code] = { time: t };
      else if (i < furthest) {
        cells[code] = "hole";
        holes += 1;
      } else cells[code] = null;
    });
    const status: AuditStatus =
      holes > 0
        ? "skip"
        : got.has(FINISH_SPLIT)
          ? "finished"
          : runner.started || furthest >= 0
            ? "running"
            : "notStarted";
    return { ...runner, cells, status, furthest };
  });
}

export type AuditSort = "bib" | "status" | "progress" | "finish";
export const AUDIT_SORTS: readonly AuditSort[] = ["bib", "status", "progress", "finish"];

const STATUS_ORDER: Record<AuditStatus, number> = {
  skip: 0,
  running: 1,
  finished: 2,
  notStarted: 3,
};

export function parseAuditSort(value: string | string[] | undefined): AuditSort {
  const raw = Array.isArray(value) ? value[0] : value;
  return (AUDIT_SORTS as readonly string[]).includes(raw ?? "") ? (raw as AuditSort) : "bib";
}

/** Filtr podle čísla (prefix) nebo části jména a řazení. */
export function filterAuditRows(
  rows: readonly AuditRow[],
  query: string,
  sort: AuditSort,
): AuditRow[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? rows.filter((r) =>
        /^\d+$/.test(q) ? String(r.bib).startsWith(q) : r.name.toLowerCase().includes(q),
      )
    : [...rows];
  const finish = (r: AuditRow) => {
    const c = r.cells[FINISH_SPLIT];
    return c && c !== "hole" ? c.time : Number.POSITIVE_INFINITY;
  };
  return filtered.sort((a, b) => {
    if (sort === "status") return STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.bib - b.bib;
    if (sort === "progress") return b.furthest - a.furthest || a.bib - b.bib;
    if (sort === "finish") return finish(a) - finish(b) || a.bib - b.bib;
    return a.bib - b.bib;
  });
}

/**
 * Fronta časů ze Stopek na stanici Čísla (Pavel 29. 11.): obsluha Čísel vidí, ke kterému
 * kliku se příští opsané číslo napáruje. Jen zobrazení – párování samo je `pairFinish`
 * (pořadím: n-tý platný klik ↔ n-té platné číslo) a tady se nemění. Čistá logika.
 */
import type { FinishIssue, FinishPair } from "./finish-core";
import type { StationRecord } from "./finish-queue-core";

/** Řádek fronty, jak ho posílá server (`GET /api/live/finish`). */
export type PairingRow = {
  /** Pořadí doběhu (1, 2, …). */
  position: number;
  /** Klik stopek (ms), null = číslo bez kliku. */
  punchedAt: number | null;
  /** Napárované číslo ze serveru, null = prázdné číslo nebo klik zatím bez čísla. */
  bib: number | null;
  /** Id zápisu čísla (UUID). Je i u prázdného čísla; chybí, když na řádku číslo ještě není. */
  bibKey?: string | null;
  issues: FinishIssue[];
  /** Id zápisu kliku (UUID z fronty stanice) – stanice podle něj pozná své kliky. */
  punchKey?: string | null;
  /** Kód stanice (záložky) Stopek, ze které klik přišel; null = starší klik / ruční. */
  station?: string | null;
  /** Obsluha, která klikla (jméno účtu). */
  operator?: string | null;
  /** Klik jiné stanice do `DOUBLE_PUNCH_MS` od předchozího – možná dvojí klik (záloha). */
  maybeDouble?: boolean;
  /** Jméno ze startovky (null = číslo zatím není, nebo v ní není). */
  runnerName?: string | null;
  /** Čistý čas v sekundách (null = ještě nespárováno / nelze spočítat). */
  time?: number | null;
};

/** Řádek pro obrazovku: navíc číslo, které zařízení ještě neodeslalo, a „příští“. */
export type PairingViewRow = PairingRow & {
  /** Číslo z fronty tohoto zařízení, které se na řádek napáruje po odeslání. */
  pendingBib: number | null;
  /** Id neodeslaného zápisu (pro in-place editaci). */
  pendingRecordId?: string | null;
  /** Na tenhle klik se napáruje příští zapsané číslo. */
  next: boolean;
};

export type PairingView = {
  rows: PairingViewRow[];
  /** Pořadí, na které padne příští zapsané číslo. */
  nextPosition: number;
  /** Příští číslo zatím nemá klik (Stopky jsou pozadu) – napáruje se, až klik přijde. */
  waitingForPunch: boolean;
  /** Kliky, které ještě čekají na číslo (včetně příštího). */
  unpairedPunches: number;
};

/**
 * Dva kliky z různých stanic Stopek blíž než tohle jsou nejspíš jeden běžec (záloha klikla
 * taky). Jen upozornění na obrazovce – párování je dál počítá jako dva kliky.
 */
export const DOUBLE_PUNCH_MS = 1000;

/** Oddělovač kódu stanice v id zápisu (`A7K2~<uuid>`). */
export const STATION_KEY_SEPARATOR = "~";

/** Kód stanice z id zápisu, nebo null (starší zápis bez kódu, ruční klik). */
export function stationOfKey(key: string | null | undefined): string | null {
  if (!key) return null;
  const match = /^([A-Z0-9]{4})~/.exec(key);
  return match ? match[1]! : null;
}

/** Páry ze serveru → řádky fronty (čas, číslo, stanice kliku, jméno a čistý čas). */
export function pairingRows(
  pairs: readonly FinishPair[],
  operators: ReadonlyMap<string, string> = new Map(),
  names: ReadonlyMap<number, string> = new Map(),
): PairingRow[] {
  let previous: { at: number; ident: string | null } | null = null;
  return pairs.map((pair) => {
    const key = pair.punch?.entryKey ?? null;
    const station = stationOfKey(key);
    const at = pair.punch?.punchedAt ?? null;
    const operator = key ? (operators.get(key) ?? null) : null;
    // stanice = kód záložky, u starších zápisů aspoň obsluha; bez obojího nelze poznat
    const ident = station ?? operator;
    const maybeDouble =
      at !== null &&
      previous !== null &&
      at - previous.at < DOUBLE_PUNCH_MS &&
      ident !== null &&
      previous.ident !== null &&
      ident !== previous.ident;
    if (at !== null) previous = { at, ident };
    const bib = pair.bib ? pair.bib.bib : null;
    return {
      position: pair.position,
      punchedAt: at,
      bib,
      bibKey: pair.bib?.entryKey ?? null,
      issues: pair.issues.filter((issue) => issue !== "missing-bib" && issue !== "missing-punch"),
      punchKey: key,
      station,
      operator,
      maybeDouble,
      runnerName: bib !== null ? (names.get(bib) ?? null) : null,
      time: pair.time,
    };
  });
}

/** Řádek fronty na stanici Stopky: globální pořadí kliků ze všech stanic + napárované číslo. */
export type WatchQueueRow = {
  /** Globální pořadí kliku (podle času), u neodeslaného kliku odhad. */
  position: number;
  at: number;
  bib: number | null;
  /** Klik z této stanice (záložky) – jen ten jde smazat. */
  own: boolean;
  /** Id místního záznamu (pro smazání), jen u vlastních. */
  recordId: string | null;
  station: string | null;
  operator: string | null;
  /** Ještě neodeslaný klik z tohoto zařízení. */
  pending: boolean;
  maybeDouble: boolean;
  /** Jméno napárovaného závodníka (null = klik bez čísla). */
  runnerName: string | null;
  /** Čistý čas v sekundách (null = klik bez čísla / bez startu). */
  time: number | null;
};

/**
 * Společná fronta Stopek: kliky všech stanic ze serveru (párování pořadím, beze změny)
 * a k nim místní neodeslané kliky, vše seřazené podle času a očíslované globálně.
 */
export function watchQueue(
  serverRows: readonly PairingRow[],
  local: readonly StationRecord[],
  ownStation: string | null,
): WatchQueueRow[] {
  const localById = new Map(local.filter((r) => r.kind === "punch").map((r) => [r.id, r]));
  const seen = new Set<string>();
  const rows: Omit<WatchQueueRow, "position">[] = [];
  for (const row of serverRows) {
    if (row.punchedAt === null) continue;
    const key = row.punchKey ?? null;
    if (key) seen.add(key);
    const record = key ? localById.get(key) : undefined;
    if (record && (record.state === "deleted" || record.state === "rejected")) continue;
    rows.push({
      at: row.punchedAt,
      bib: row.bib,
      own: Boolean(record) || (ownStation !== null && row.station === ownStation),
      recordId: record?.id ?? null,
      station: row.station ?? null,
      operator: row.operator ?? null,
      pending: false,
      maybeDouble: Boolean(row.maybeDouble),
      runnerName: row.runnerName ?? null,
      time: row.time ?? null,
    });
  }
  for (const record of localById.values()) {
    if (seen.has(record.id)) continue;
    if (record.state !== "pending") continue;
    rows.push({
      at: record.at,
      bib: null,
      own: true,
      recordId: record.id,
      station: ownStation,
      operator: null,
      pending: true,
      maybeDouble: false,
      runnerName: null,
      time: null,
    });
  }
  rows.sort((a, b) => a.at - b.at);
  return rows.map((row, index) => ({ ...row, position: index + 1 }));
}

/** Neodeslaný zápis čísla (včetně prázdného) v pořadí opsání. */
export type PendingBibEntry = { id: string; bib: number | null };

/** Neodeslaná čísla tohoto zařízení v pořadí opsání (null = prázdné / nečitelné). */
export function pendingBibsOf(records: readonly StationRecord[]): PendingBibEntry[] {
  return records
    .filter(
      (r) =>
        r.kind === "bib" && r.state === "pending" && (r.bib === null || typeof r.bib === "number"),
    )
    .sort((a, b) => a.at - b.at)
    .map((r) => ({ id: r.id, bib: r.bib ?? null }));
}

/** Řádek už má zápis čísla (i prázdný) – další číslo spadne až za něj. */
export function pairingSlotFilled(row: Pick<PairingRow, "bib" | "bibKey">): boolean {
  return row.bib !== null || Boolean(row.bibKey);
}

/**
 * Místní opravy už odeslaných čísel (podle bibKey) se projeví hned, než se fronta znovu načte.
 * Pořadí řádků se nemění.
 */
export function overlayBibEdits(
  rows: readonly PairingRow[],
  overrides: ReadonlyMap<string, number | null>,
): PairingRow[] {
  if (overrides.size === 0) return [...rows];
  return rows.map((row) => {
    if (!row.bibKey || !overrides.has(row.bibKey)) return row;
    const bib = overrides.get(row.bibKey) ?? null;
    return { ...row, bib, runnerName: bib === null ? null : (row.runnerName ?? null) };
  });
}

/**
 * Promítne neodeslaná čísla zařízení do fronty stejně, jak je spáruje server: čísla
 * ze serveru obsazují pořadí 1…B, neodeslaná pak B+1…B+L, příští číslo padne na B+L+1.
 */
export function projectPairing(
  serverRows: readonly PairingRow[],
  pendingBibs: readonly PendingBibEntry[],
): PairingView {
  const sorted = [...serverRows].sort((a, b) => a.position - b.position);
  const paired = sorted.filter((row) => pairingSlotFilled(row)).length;
  const nextPosition = paired + pendingBibs.length + 1;
  const rows: PairingViewRow[] = sorted.map((row) => {
    const offset = row.position - paired - 1;
    const pending =
      !pairingSlotFilled(row) && offset >= 0 && offset < pendingBibs.length
        ? pendingBibs[offset]!
        : null;
    return {
      ...row,
      pendingBib: pending ? pending.bib : null,
      pendingRecordId: pending?.id ?? null,
      next: row.position === nextPosition && row.punchedAt !== null,
    };
  });
  // neodeslaná čísla nad počet kliků: řádky bez kliku (párování je doplní, až klik přijde)
  const last = rows.length ? rows[rows.length - 1]!.position : 0;
  for (let position = Math.max(last, paired) + 1; position < nextPosition; position += 1) {
    const pending = pendingBibs[position - paired - 1] ?? null;
    rows.push({
      position,
      punchedAt: null,
      bib: null,
      issues: [],
      pendingBib: pending ? pending.bib : null,
      pendingRecordId: pending?.id ?? null,
      next: false,
    });
  }
  const waitingForPunch = !rows.some((row) => row.next);
  const unpairedPunches = rows.filter(
    (row) =>
      row.punchedAt !== null &&
      !pairingSlotFilled(row) &&
      row.pendingRecordId == null &&
      row.pendingBib === null,
  ).length;
  return { rows, nextPosition, waitingForPunch, unpairedPunches };
}

/**
 * Výřez fronty pro mobil (kompaktně nad seznamem): pár řádků před příštím, příští a pár za ním.
 * Bez příštího kliku konec fronty.
 */
export function compactPairing(view: PairingView, before = 1, after = 2): PairingViewRow[] {
  const index = view.rows.findIndex((row) => row.position === view.nextPosition);
  const anchor = index === -1 ? view.rows.length : index;
  return view.rows.slice(Math.max(0, anchor - before), anchor + after + 1);
}

/** Které posuny čísla (šipky) jsou u řádku fronty možné. */
export type BibMoves = { later: boolean; earlier: boolean };

/**
 * Šipky u čísla ve frontě (MD-100): `later` (↑ na obrazovce, novější) prohodí číslo s dalším
 * řádkem, nebo ho posune na čas bez čísla; `earlier` (↓) s předchozím. Zakázané jsou na kraji
 * fronty a u řádků s ještě neodeslaným číslem (server je zatím nezná).
 */
export function bibMoves(rows: readonly PairingViewRow[], position: number): BibMoves {
  const byPosition = new Map(rows.map((row) => [row.position, row]));
  const row = byPosition.get(position);
  if (!row || !row.bibKey || row.pendingRecordId) return { later: false, earlier: false };
  const after = byPosition.get(position + 1);
  const before = byPosition.get(position - 1);
  const emptyTime = (r: PairingViewRow) =>
    r.punchedAt !== null && !r.bibKey && r.pendingBib === null && !r.pendingRecordId;
  return {
    later: Boolean(after && !after.pendingRecordId && (after.bibKey || emptyTime(after))),
    earlier: Boolean(before && before.bibKey && !before.pendingRecordId),
  };
}

/** Co dělá `Smazat` u řádku fronty Čísel: čas ze stopek, nebo číslo bez kliku. */
export type RowDeleteAction =
  | { kind: "punch"; key: string }
  | { kind: "bib"; key: string }
  | { kind: "pending-bib"; id: string };

export function rowDeleteAction(
  row: Pick<PairingViewRow, "punchedAt" | "punchKey" | "bibKey" | "pendingRecordId">,
): RowDeleteAction | null {
  if (row.punchedAt !== null && row.punchKey) return { kind: "punch", key: row.punchKey };
  if (row.pendingRecordId) return { kind: "pending-bib", id: row.pendingRecordId };
  if (row.bibKey) return { kind: "bib", key: row.bibKey };
  return null;
}

/** Fronta Čísel jako Stopky: nejnovější (nejvyšší pořadí) nahoře. */
export function newestFirst(rows: readonly PairingViewRow[]): PairingViewRow[] {
  return [...rows].sort((a, b) => b.position - a.position);
}

/** Závažnost nestandardního řádku fronty Čísel (podbarvení celého řádku). */
export type PairingAlertLevel = "error" | "warning" | "info";

export type PairingAlert = {
  level: PairingAlertLevel;
  /** Co je na řádku nestandardní (pro testy a čtečky; text má obrazovka u štítků). */
  reasons: string[];
};

const ALERT_RANK: Record<PairingAlertLevel, number> = { error: 3, warning: 2, info: 1 };

const ISSUE_LEVEL: Record<FinishIssue, PairingAlertLevel> = {
  "missing-bib": "warning",
  "missing-punch": "warning",
  "unknown-bib": "error", // číslo není ve startovce
  "duplicate-bib": "error", // číslo už ve frontě je
  "before-start": "error", // cíl dřív než start („ještě na startu“)
  "too-long": "error", // přes 4 h
  "too-fast": "warning", // nejspíš posun párování
  "manual-kept": "info", // ruční čas admina má přednost
};

/**
 * Nestandardní stav řádku fronty Čísel, který se má na obrazovce podbarvit celý (ne jen
 * štítkem): chyby (červená) = číslo mimo startovku, duplicita, cíl před startem, přes 4 h;
 * upozornění (jantarová) = podezřele rychlý čas, možný dvojí klik, číslo bez času ze stopek,
 * prázdné / nečitelné číslo; info (modrá) = ručně zapsaný čas. Běžný řádek (i „příští“ čas
 * bez čísla a neodeslané číslo) nic nehlásí → null.
 */
export function pairingAlert(
  row: Pick<
    PairingViewRow,
    "issues" | "maybeDouble" | "punchedAt" | "bib" | "bibKey" | "pendingBib" | "pendingRecordId"
  >,
): PairingAlert | null {
  const found: { level: PairingAlertLevel; reason: string }[] = [];
  for (const issue of row.issues) found.push({ level: ISSUE_LEVEL[issue], reason: issue });
  if (row.maybeDouble) found.push({ level: "warning", reason: "maybe-double" });
  const hasBibRecord = Boolean(row.bibKey) || Boolean(row.pendingRecordId);
  if (row.punchedAt === null && hasBibRecord) found.push({ level: "warning", reason: "no-punch" });
  if (hasBibRecord && row.bib === null && row.pendingBib === null) {
    found.push({ level: "warning", reason: "blank-bib" });
  }
  if (found.length === 0) return null;
  const level = found.reduce<PairingAlertLevel>(
    (top, item) => (ALERT_RANK[item.level] > ALERT_RANK[top] ? item.level : top),
    "info",
  );
  return { level, reasons: found.map((item) => item.reason) };
}

/** Třídy podbarvení celého řádku (světlý i tmavý režim) a široký levý pruh. */
export const PAIRING_ALERT_CLASSES: Record<PairingAlertLevel, string> = {
  error:
    "border-red-600 border-l-8 bg-red-500/20 text-red-950 dark:border-red-400 dark:bg-red-500/30 dark:text-red-50",
  warning:
    "border-amber-500 border-l-8 bg-amber-400/30 text-amber-950 dark:border-amber-400 dark:bg-amber-400/25 dark:text-amber-50",
  info: "border-sky-500 border-l-8 bg-sky-500/15 text-sky-950 dark:border-sky-400 dark:bg-sky-400/20 dark:text-sky-50",
};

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
  /** Napárované číslo ze serveru, null = klik zatím bez čísla. */
  bib: number | null;
  issues: FinishIssue[];
};

/** Řádek pro obrazovku: navíc číslo, které zařízení ještě neodeslalo, a „příští“. */
export type PairingViewRow = PairingRow & {
  /** Číslo z fronty tohoto zařízení, které se na řádek napáruje po odeslání. */
  pendingBib: number | null;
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

/** Páry ze serveru → řádky fronty (beze jmen, jen co stanice potřebuje). */
export function pairingRows(pairs: readonly FinishPair[]): PairingRow[] {
  return pairs.map((pair) => ({
    position: pair.position,
    punchedAt: pair.punch?.punchedAt ?? null,
    bib: pair.bib?.bib ?? null,
    issues: pair.issues.filter((issue) => issue !== "missing-bib" && issue !== "missing-punch"),
  }));
}

/** Neodeslaná čísla tohoto zařízení v pořadí opsání. */
export function pendingBibsOf(records: readonly StationRecord[]): number[] {
  return records
    .filter((r) => r.kind === "bib" && r.state === "pending" && typeof r.bib === "number")
    .sort((a, b) => a.at - b.at)
    .map((r) => r.bib as number);
}

/**
 * Promítne neodeslaná čísla zařízení do fronty stejně, jak je spáruje server: čísla
 * ze serveru obsazují pořadí 1…B, neodeslaná pak B+1…B+L, příští číslo padne na B+L+1.
 */
export function projectPairing(
  serverRows: readonly PairingRow[],
  pendingBibs: readonly number[],
): PairingView {
  const sorted = [...serverRows].sort((a, b) => a.position - b.position);
  const paired = sorted.filter((row) => row.bib !== null).length;
  const nextPosition = paired + pendingBibs.length + 1;
  const rows: PairingViewRow[] = sorted.map((row) => {
    const offset = row.position - paired - 1;
    const pendingBib =
      row.bib === null && offset >= 0 && offset < pendingBibs.length ? pendingBibs[offset]! : null;
    return { ...row, pendingBib, next: row.position === nextPosition && row.punchedAt !== null };
  });
  // neodeslaná čísla nad počet kliků: řádky bez kliku (párování je doplní, až klik přijde)
  const last = rows.length ? rows[rows.length - 1]!.position : 0;
  for (let position = Math.max(last, paired) + 1; position < nextPosition; position += 1) {
    rows.push({
      position,
      punchedAt: null,
      bib: null,
      issues: [],
      pendingBib: pendingBibs[position - paired - 1] ?? null,
      next: false,
    });
  }
  const waitingForPunch = !rows.some((row) => row.next);
  const unpairedPunches = rows.filter(
    (row) => row.punchedAt !== null && row.bib === null && row.pendingBib === null,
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

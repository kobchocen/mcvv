/**
 * Duplicita čísla na mezičase (MD-70 / A7): první zápis zatím platí, nový je v deníku
 * jako `outcome: "duplicate"`. Obsluha ho umí uvolnit na díru (✗) nebo potvrdit (✓)
 * a původní zápis uvolnit na díru. Čistá logika bez DB.
 *
 * Oficiální čas je řádek `mcvv_split` (klíč číslo + ročník + kontrola). Díra je razítko
 * bez čísla (`mcvv_split_entry.action = stamp`, `outcome = hole`, `cislo = 0`) se stejným
 * okamžikem průchodu, takže ji šéf trati později dopáruje v Přehledu trati.
 */
import { conflictExistingTime } from "./manual-core";

export const DUP_DROP = "dup-drop" as const;
export const DUP_TAKE = "dup-take" as const;
export type DuplicateAction = typeof DUP_DROP | typeof DUP_TAKE;
export type DuplicateDecision = "drop" | "take";

export function isDuplicateAction(action: string): action is DuplicateAction {
  return action === DUP_DROP || action === DUP_TAKE;
}

export function decisionFromAction(action: DuplicateAction): DuplicateDecision {
  return action === DUP_DROP ? "drop" : "take";
}

export type DuplicateJournal = {
  entryKey: string;
  year: number;
  split: string;
  bib: number;
  time: number | null;
  punchedAt: Date | null;
  action: string;
  outcome: string;
  note: string | null;
};

export type DuplicateResolveReason = "missing" | "not-duplicate" | "stale" | "no-punch";

export type DuplicatePlan =
  | { ok: false; reason: DuplicateResolveReason }
  | {
      ok: true;
      decision: DuplicateDecision;
      bib: number;
      split: string;
      year: number;
      /** Čas v mcvv_split před rozhodnutím. */
      officialTimeBefore: number;
      /** Čas v mcvv_split po rozhodnutí (u ✗ stejný, u ✓ čas nového zápisu). */
      officialTimeAfter: number;
      /** Průchod, který se stane dírou (razítko bez čísla). */
      holeFrom: { key: string; punchedAt: Date; time: number | null };
      /** U ✓: nový zápis, který převezme mcvv_split. */
      take?: { key: string; time: number; punchedAt: Date };
    };

/** Okamžik razítka: z zařízení, nebo zpětně z času od startu. */
export function punchedAtOf(
  entry: { punchedAt: Date | null; time: number | null },
  startAt: Date,
): Date | null {
  if (entry.punchedAt) return entry.punchedAt;
  if (entry.time === null) return null;
  return new Date(startAt.getTime() + entry.time * 1000);
}

/**
 * Duplicitu lze řešit, jen když oficiální čas v mcvv_split pořád odpovídá tomu,
 * proti kterému vznikla (`existing=` v poznámce). Chybí-li snímek, stačí, že řádek existuje.
 */
export function duplicateStillCurrent(
  note: string | null | undefined,
  current: { time: number } | null,
): boolean {
  if (current === null) return false;
  const existing = conflictExistingTime(note);
  if (existing === null) return true;
  return current.time === existing;
}

export function parseDuplicateResultNote(note: string | null | undefined): {
  stampKey?: string;
  releasedKey?: string;
} {
  const stamp = /(?:^|;)stamp=([A-Za-z0-9-]{8,64})/.exec(note ?? "");
  const released = /(?:^|;)released=([A-Za-z0-9-]{8,64})/.exec(note ?? "");
  return {
    ...(stamp ? { stampKey: stamp[1] } : {}),
    ...(released ? { releasedKey: released[1] } : {}),
  };
}

export function duplicateResultNote(input: {
  stampKey: string;
  releasedKey: string;
  from: number;
  to: number;
  by: number;
}): string {
  return `stamp=${input.stampKey};released=${input.releasedKey};from=${input.from};to=${input.to};by=${input.by}`.slice(
    0,
    255,
  );
}

/**
 * Co se stane s oficiálním časem a kterou stopu uvolnit na díru.
 * Neřeší zápis do deníku (to dělá volající).
 */
export function planDuplicateResolve(input: {
  decision: DuplicateDecision;
  duplicate: DuplicateJournal | null;
  official: { time: number } | null;
  officialEntry: DuplicateJournal | null;
  startAt: Date;
}): DuplicatePlan {
  const dup = input.duplicate;
  if (!dup) return { ok: false, reason: "missing" };
  if (dup.outcome !== "duplicate") return { ok: false, reason: "not-duplicate" };
  if (dup.time === null || !input.official) return { ok: false, reason: "stale" };
  if (!duplicateStillCurrent(dup.note, input.official)) return { ok: false, reason: "stale" };

  if (input.decision === "drop") {
    const at = punchedAtOf(dup, input.startAt);
    if (!at) return { ok: false, reason: "no-punch" };
    return {
      ok: true,
      decision: "drop",
      bib: dup.bib,
      split: dup.split,
      year: dup.year,
      officialTimeBefore: input.official.time,
      officialTimeAfter: input.official.time,
      holeFrom: { key: dup.entryKey, punchedAt: at, time: dup.time },
    };
  }

  const officialEntry = input.officialEntry;
  if (!officialEntry || officialEntry.time !== input.official.time) {
    return { ok: false, reason: "stale" };
  }
  const holeAt = punchedAtOf(officialEntry, input.startAt);
  const takeAt = punchedAtOf(dup, input.startAt);
  if (!holeAt || !takeAt) return { ok: false, reason: "no-punch" };
  return {
    ok: true,
    decision: "take",
    bib: dup.bib,
    split: dup.split,
    year: dup.year,
    officialTimeBefore: input.official.time,
    officialTimeAfter: dup.time,
    holeFrom: { key: officialEntry.entryKey, punchedAt: holeAt, time: officialEntry.time },
    take: { key: dup.entryKey, time: dup.time, punchedAt: takeAt },
  };
}

/** Pořadí na kontrole podle oficiálního času (stejný čas → nižší číslo dřív). */
export function rankBySplitTime(splits: readonly { bib: number; time: number }[]): number[] {
  return [...splits].sort((a, b) => a.time - b.time || a.bib - b.bib).map((row) => row.bib);
}

/**
 * Vyhodnocení staré neodeslané fronty stanice Čísla (B10).
 * Čistá logika bez prohlížečových API – práh, stáří a kalendářní den v Europe/Prague.
 */

/** Po 2 minutách ve frontě je zápis „starý“ a obsluha dostane výrazné varování. */
export const STALE_FINISH_OUTBOX_MS = 2 * 60_000;

/**
 * Po 24 h server razítko odmítne (`checkStamp` ve finish-core) – varování je proto červenější.
 * Stejně tak zápis z předchozího dne / bez razítka (starší verze nebo dřívější relace).
 */
export const STALE_FINISH_OUTBOX_CRITICAL_MS = 24 * 60 * 60_000;

export type StaleQueueOp = { queuedAt?: number };

export type FinishQueueAgeParts = {
  days: number;
  hours: number;
  minutes: number;
};

export type StaleFinishOutbox = {
  count: number;
  /** Epoch ms nejstaršího známého `queuedAt`; `null`, když žádný zápis razítko nemá. */
  oldestQueuedAt: number | null;
  /** Stáří nejstaršího známého razítka; `null` u fronty jen ze starší verze bez `queuedAt`. */
  ageMs: number | null;
  missingTimestamp: boolean;
  previousDay: boolean;
  severity: "warning" | "critical";
};

/** `queuedAt` jen když je to konečné číslo; jinak záznam ze starší verze bez razítka. */
export function finishOpQueuedAt(op: StaleQueueOp): number | null {
  return typeof op.queuedAt === "number" && Number.isFinite(op.queuedAt) ? op.queuedAt : null;
}

/** Kalendářní den v Europe/Prague (`YYYY-MM-DD`). */
export function pragueDateKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export function isPreviousPragueDay(queuedAt: number, now: number): boolean {
  return pragueDateKey(queuedAt) < pragueDateKey(now);
}

/** Rozloží stáří na dny / hodiny / minuty (dolů). */
export function finishQueueAgeParts(ageMs: number): FinishQueueAgeParts {
  const totalMinutes = Math.max(0, Math.floor(ageMs / 60_000));
  return {
    days: Math.floor(totalMinutes / (60 * 24)),
    hours: Math.floor((totalMinutes % (60 * 24)) / 60),
    minutes: totalMinutes % 60,
  };
}

/**
 * Je nejstarší neodeslaná položka stará? Prázdná fronta → `null`.
 * Záznam bez `queuedAt` (starší verze) se bere jako starý hned.
 */
export function evaluateStaleFinishOutbox(
  outbox: readonly StaleQueueOp[],
  now: number,
  options?: { thresholdMs?: number; criticalMs?: number },
): StaleFinishOutbox | null {
  if (outbox.length === 0) return null;
  const thresholdMs = options?.thresholdMs ?? STALE_FINISH_OUTBOX_MS;
  const criticalMs = options?.criticalMs ?? STALE_FINISH_OUTBOX_CRITICAL_MS;

  let oldest: number | null = null;
  let missingTimestamp = false;
  for (const op of outbox) {
    const queuedAt = finishOpQueuedAt(op);
    if (queuedAt === null) {
      missingTimestamp = true;
      continue;
    }
    if (oldest === null || queuedAt < oldest) oldest = queuedAt;
  }

  const ageMs = oldest === null ? null : Math.max(0, now - oldest);
  const previousDay = oldest !== null && isPreviousPragueDay(oldest, now);
  const overThreshold = ageMs !== null && ageMs >= thresholdMs;
  if (!missingTimestamp && !previousDay && !overThreshold) return null;

  const overCritical = ageMs !== null && ageMs >= criticalMs;
  return {
    count: outbox.length,
    oldestQueuedAt: oldest,
    ageMs,
    missingTimestamp,
    previousDay,
    severity: missingTimestamp || previousDay || overCritical ? "critical" : "warning",
  };
}

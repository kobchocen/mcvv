/**
 * Klepnutí na tlačítko CÍL (Stopky): čas se bere v okamžiku stisku (desetiny),
 * ale na dotyku se zapíše až při uvolnění, a jen když prst skoro nepohnul.
 * Scroll (posun > práh) nebo zrušení gesta klik nezapíše. Myš zapisuje hned
 * při stisku, stejně jako dřív (Tomáš Šlajs, 3. 12. 2026).
 */

/** Posun nad touto vzdáleností (px) je scroll, ne klepnutí. */
export const FINISH_PUNCH_MOVE_THRESHOLD_PX = 10;

export type FinishPunchPointerEvent = {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
};

/** Rozpracované klepnutí prstem / perem (ne myší). */
export type FinishPunchAttempt = {
  pointerId: number;
  /** Razítko ze `pointerdown` (už s korekcí hodin). */
  at: number;
  x: number;
  y: number;
  cancelled: boolean;
};

export function finishPunchDistance(
  from: Pick<FinishPunchAttempt, "x" | "y">,
  event: Pick<FinishPunchPointerEvent, "clientX" | "clientY">,
): number {
  return Math.hypot(event.clientX - from.x, event.clientY - from.y);
}

export function isFinishMousePointer(pointerType: string): boolean {
  return pointerType === "mouse";
}

/**
 * Začátek gesta. Myš: hned zapsat (`punchNow`). Dotyk/pero: zapamatovat čas a
 * souřadnice. Druhý prst (`pointerId` jiný než rozpracovaný) se ignoruje.
 */
export function armFinishPunch(
  attempt: FinishPunchAttempt | null,
  event: FinishPunchPointerEvent,
  now: number,
): { attempt: FinishPunchAttempt | null; punchNow: boolean } {
  if (isFinishMousePointer(event.pointerType)) {
    return { attempt: null, punchNow: true };
  }
  if (attempt && attempt.pointerId !== event.pointerId) {
    return { attempt, punchNow: false };
  }
  return {
    attempt: {
      pointerId: event.pointerId,
      at: now,
      x: event.clientX,
      y: event.clientY,
      cancelled: false,
    },
    punchNow: false,
  };
}

/** Při pohybu nad práh se pokus zruší a už se nezapíše, i kdyby se prst vrátil. */
export function moveFinishPunch(
  attempt: FinishPunchAttempt | null,
  event: FinishPunchPointerEvent,
): FinishPunchAttempt | null {
  if (!attempt || attempt.pointerId !== event.pointerId || attempt.cancelled) return attempt;
  if (finishPunchDistance(attempt, event) > FINISH_PUNCH_MOVE_THRESHOLD_PX) {
    return { ...attempt, cancelled: true };
  }
  return attempt;
}

export function cancelFinishPunch(
  attempt: FinishPunchAttempt | null,
  pointerId: number,
): FinishPunchAttempt | null {
  if (!attempt || attempt.pointerId !== pointerId) return attempt;
  return null;
}

/**
 * Uvolnění prstu. Zápis jen když gesto nebylo zrušené a posun je ≤ práh.
 * Čas = původní razítko ze stisku, ne okamžik uvolnění. Cizí `pointerId` se ignoruje.
 */
export function releaseFinishPunch(
  attempt: FinishPunchAttempt | null,
  event: FinishPunchPointerEvent,
): { attempt: FinishPunchAttempt | null; punchAt: number | null } {
  if (!attempt || attempt.pointerId !== event.pointerId) {
    return { attempt, punchAt: null };
  }
  const moved = finishPunchDistance(attempt, event);
  const punchAt = !attempt.cancelled && moved <= FINISH_PUNCH_MOVE_THRESHOLD_PX ? attempt.at : null;
  return { attempt: null, punchAt };
}

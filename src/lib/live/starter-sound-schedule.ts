/**
 * Lookahead plánování zvukových signálů startéra.
 *
 * Čisté funkce bez AudioContextu: které tóny naplánovat, které nechat,
 * které zrušit a které jen označit jako prošlé (nikdy je nepřehrát se zpožděním).
 */
import { cuesFor, type Cue, type StarterSoundMode } from "./starter-core";

/** Horizont, v němž se tóny kotví na audio hodiny. */
export const SOUND_LOOKAHEAD_MS = 8_000;
/** Starší tón se přeskočí, nikdy se nepřehrává „teď“ v hromadě s dalším. */
export const SOUND_LATE_TOLERANCE_MS = 50;
/** Klíče startů starších než tato doba se průběžně odmazávají. */
export const SOUND_PRUNE_AFTER_MS = 60_000;
/** Při větším skoku offsetu hodin se nepřehrané tóny přeplánují. */
export const SOUND_CLOCK_RESYNC_MS = 20;

export function cueScheduleKey(
  startMs: number,
  index: number,
  sound: string,
  soundWhen: string,
): string {
  return `${startMs}:${index}:${sound}:${soundWhen}`;
}

/** První pole klíče je čas startu v ms (viz `cueScheduleKey`). */
export function startMsFromCueKey(key: string): number | null {
  const start = Number(key.split(":")[0]);
  return Number.isFinite(start) ? start : null;
}

export type PlannedCue = {
  key: string;
  cue: Cue;
  startMs: number;
  index: number;
  delayMs: number;
};

export type CuePlan = {
  /** Nové tóny k zakotvení na `AudioContext.currentTime`. */
  schedule: PlannedCue[];
  /** Už naplánované klíče, které mají zůstat (včetně právě znějících / dohraných). */
  keep: string[];
  /** Existující klíče ke zrušení (`osc.stop` jen u ještě nepřehraných). */
  cancel: string[];
  /** Tóny víc než `lateToleranceMs` v minulosti — zapamatovat, nepřehrát. */
  skipLate: PlannedCue[];
};

export function planStarterCues(input: {
  nowMs: number;
  starts: readonly number[];
  sound: StarterSoundMode;
  soundWhen: string;
  existingKeys: readonly string[];
  lookaheadMs?: number;
  lateToleranceMs?: number;
  /** Zrušit a znovu zakotvit i už naplánované tóny (resync hodin). */
  rescheduleExisting?: boolean;
}): CuePlan {
  const lookaheadMs = input.lookaheadMs ?? SOUND_LOOKAHEAD_MS;
  const lateToleranceMs = input.lateToleranceMs ?? SOUND_LATE_TOLERANCE_MS;
  const existing = new Set(input.existingKeys);
  const keep: string[] = [];
  const cancel: string[] = [];
  const schedule: PlannedCue[] = [];
  const skipLate: PlannedCue[] = [];
  const retained = new Set<string>();

  for (const startMs of input.starts) {
    for (const [index, cue] of cuesFor(input.sound, startMs).entries()) {
      const key = cueScheduleKey(startMs, index, input.sound, input.soundWhen);
      const delayMs = cue.at - input.nowMs;
      const planned: PlannedCue = { key, cue, startMs, index, delayMs };

      if (delayMs < -lateToleranceMs) {
        retained.add(key);
        if (existing.has(key)) keep.push(key);
        else skipLate.push(planned);
        continue;
      }
      if (delayMs > lookaheadMs) continue;

      retained.add(key);
      if (existing.has(key) && !input.rescheduleExisting) {
        keep.push(key);
        continue;
      }
      if (existing.has(key)) cancel.push(key);
      schedule.push(planned);
    }
  }

  for (const key of existing) {
    if (!retained.has(key) && !cancel.includes(key)) cancel.push(key);
  }

  return { schedule, keep, cancel, skipLate };
}

/** Odstraní jen klíče startů starších než `pruneAfterMs` — aktuální odpočet nechá. */
export function pruneCueKeys(
  keys: readonly string[],
  nowMs: number,
  pruneAfterMs = SOUND_PRUNE_AFTER_MS,
): { keep: string[]; drop: string[] } {
  const keep: string[] = [];
  const drop: string[] = [];
  for (const key of keys) {
    const startMs = startMsFromCueKey(key);
    if (startMs !== null && startMs < nowMs - pruneAfterMs) drop.push(key);
    else keep.push(key);
  }
  return { keep, drop };
}

export function shouldRescheduleOnClockShift(
  previousOffsetMs: number | null,
  nextOffsetMs: number,
  thresholdMs = SOUND_CLOCK_RESYNC_MS,
): boolean {
  if (previousOffsetMs === null) return false;
  return Math.abs(nextOffsetMs - previousOffsetMs) >= thresholdMs;
}

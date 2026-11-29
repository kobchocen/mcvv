/**
 * Kdy přehrát zvuk Startu (MD-49 body 10 a 11): bez zvuku, jen když má někdo
 * startovat, nebo stále (každý interval, i prázdný).
 */
export const STARTER_SOUND_WHEN = ["off", "when_due", "always"] as const;
export type StarterSoundWhen = (typeof STARTER_SOUND_WHEN)[number];
export const DEFAULT_STARTER_SOUND_WHEN: StarterSoundWhen = "when_due";
export const STARTER_SOUND_WHEN_KEY = "mcvv-starter-sound-when";

export function parseStarterSoundWhen(value: unknown): StarterSoundWhen {
  return STARTER_SOUND_WHEN.includes(value as StarterSoundWhen)
    ? (value as StarterSoundWhen)
    : DEFAULT_STARTER_SOUND_WHEN;
}

export function nextStarterSoundWhen(current: StarterSoundWhen): StarterSoundWhen {
  const index = STARTER_SOUND_WHEN.indexOf(current);
  return STARTER_SOUND_WHEN[(index + 1) % STARTER_SOUND_WHEN.length] ?? DEFAULT_STARTER_SOUND_WHEN;
}

/**
 * Časy intervalových startů v okně kolem `nowMs` (včetně prázdných slotů).
 * Zarovnáno na nulu závodu.
 */
export function upcomingStartSlots(input: {
  zeroMs: number;
  intervalS: number;
  nowMs: number;
  /** Kolik sekund před a po teď plánovat (výchozí 8 s pokryje odpočet). */
  windowS?: number;
}): number[] {
  const intervalMs = input.intervalS * 1000;
  if (!(intervalMs > 0) || !Number.isFinite(input.zeroMs)) return [];
  const windowMs = (input.windowS ?? 8) * 1000;
  const from = input.nowMs - 1000;
  const until = input.nowMs + windowMs;
  let slot = input.zeroMs;
  if (slot < from) {
    const steps = Math.ceil((from - slot) / intervalMs);
    slot += steps * intervalMs;
  }
  const out: number[] = [];
  while (slot <= until) {
    if (slot >= from) out.push(slot);
    slot += intervalMs;
    if (out.length > 20) break;
  }
  return out;
}

/** Startovní časy, pro které se má naplánovat zvuk. */
export function soundStartTimes(input: {
  when: StarterSoundWhen;
  dueStarts: readonly number[];
  zeroMs: number;
  intervalS: number;
  nowMs: number;
}): number[] {
  if (input.when === "off") return [];
  if (input.when === "when_due") return [...new Set(input.dueStarts)].sort((a, b) => a - b);
  return upcomingStartSlots({
    zeroMs: input.zeroMs,
    intervalS: input.intervalS,
    nowMs: input.nowMs,
  });
}

/**
 * DNF – vzdal / nedokončil (#538, varianta B). Čisté funkce bez DB: důvod označení a stav
 * čísla pro živé výsledky.
 */

export const DNF_REASON_MIN = 3;
export const DNF_REASON_MAX = 255;

/** Důvod označení / zrušení DNF: povinný, jednořádkový, 3–255 znaků. */
export function parseDnfReason(raw: string): string | null {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (clean.length < DNF_REASON_MIN) return null;
  return clean.slice(0, DNF_REASON_MAX);
}

/**
 * Zpětná simulace závodu – stav simulace bez databáze (čistá logika).
 *
 * Simulace nemá žádný řádek v DB: celý její stav je v podepsaném tokenu `?sim=` (ročník,
 * reálný okamžik spuštění, virtuální nula, zrychlení, reálný konec). Virtuální čas je skutečný
 * čas dne závodu simulovaného ročníku – v okamžiku spuštění je virtuálně nula ročníku (např.
 * 10:15) a dál běží `zrychlení×` rychleji. Pořadatelé (nula pořadatelů ráno) jsou tak v tu chvíli
 * přesně tam, kde ve skutečném závodě byli, a co doběhli dřív, je hned vidět.
 */

/** Volitelná zrychlení na stránce simulace. */
export const SIM_SPEEDS = [1, 2, 5, 10] as const;
export type SimSpeed = (typeof SIM_SPEEDS)[number];

/** Simulace skončí 5 min simulovaného času po doběhu posledního závodníka. */
export const SIM_TAIL_S = 5 * 60;

export const SIM_TOKEN_VERSION = 1;

/** Simulovat jde jen skutečné ročníky (ne stínový ročník testu 9026). */
export const SIM_MIN_YEAR = 1993;
export const SIM_MAX_YEAR = 2999;

export type SimToken = {
  v: typeof SIM_TOKEN_VERSION;
  /** Simulovaný ročník. */
  y: number;
  /** Reálný okamžik spuštění (epoch ms) – v tu chvíli je virtuálně nula ročníku. */
  t0: number;
  /** Virtuální nula = skutečná nula ročníku v den závodu (epoch ms). */
  z: number;
  /** Zrychlení. */
  s: SimSpeed;
  /** Reálný konec simulace (epoch ms). */
  e: number;
};

export function isSimSpeed(value: unknown): value is SimSpeed {
  return typeof value === "number" && (SIM_SPEEDS as readonly number[]).includes(value);
}

/** Zrychlení z formuláře; cokoli jiného → 1×. */
export function parseSimSpeed(raw: unknown): SimSpeed {
  const value = typeof raw === "string" ? Number(raw.trim().replace(/[x×]$/i, "")) : raw;
  return isSimSpeed(value) ? value : 1;
}

export function isSimYear(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= SIM_MIN_YEAR &&
    value <= SIM_MAX_YEAR
  );
}

const isMs = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** Obsah tokenu po ověření podpisu; nesmysl → null. */
export function parseSimPayload(value: unknown): SimToken | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  if (o.v !== SIM_TOKEN_VERSION || !isSimYear(o.y) || !isSimSpeed(o.s)) return null;
  if (!isMs(o.t0) || !isMs(o.z) || !isMs(o.e) || o.e <= o.t0) return null;
  return { v: SIM_TOKEN_VERSION, y: o.y, t0: o.t0, z: o.z, s: o.s, e: o.e };
}

/** Virtuální „teď“ (epoch ms) v reálném okamžiku `realMs`. */
export function virtualNowMs(token: Pick<SimToken, "t0" | "z" | "s">, realMs: number): number {
  return token.z + (realMs - token.t0) * token.s;
}

/** Reálný okamžik, kdy virtuální čas dosáhne `virtualMs`. */
export function realAtVirtual(token: Pick<SimToken, "t0" | "z" | "s">, virtualMs: number): number {
  return token.t0 + Math.ceil((virtualMs - token.z) / token.s);
}

export type SimState = "running" | "ended";

export function simState(token: Pick<SimToken, "e">, realMs: number): SimState {
  return realMs >= token.e ? "ended" : "running";
}

/**
 * Token nové simulace: spuštění teď = virtuální nula ročníku, konec = `virtualEndMs` (doběh
 * posledního + 5 min) přepočtený zrychlením na reálný čas.
 */
export function planSimToken(input: {
  year: number;
  zeroMs: number;
  virtualEndMs: number;
  speed: SimSpeed;
  nowMs: number;
}): SimToken {
  const t0 = Math.floor(input.nowMs);
  const span = Math.max(1000, input.virtualEndMs - input.zeroMs);
  return {
    v: SIM_TOKEN_VERSION,
    y: input.year,
    t0,
    z: Math.floor(input.zeroMs),
    s: input.speed,
    e: t0 + Math.ceil(span / input.speed),
  };
}

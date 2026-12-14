import { isSimYear, parseSimSpeed, type SimSpeed } from "./token-core";

/** Formulář spuštění simulace (čistá logika): ročník a zrychlení, ostatní se zahodí. */
export type SimForm =
  { ok: true; year: number; speed: SimSpeed } | { ok: false; error: "bad_year" };

export function parseSimForm(year: string | null, speed: string | null): SimForm {
  const y = year && /^\d{4}$/.test(year.trim()) ? Number(year.trim()) : NaN;
  if (!isSimYear(y)) return { ok: false, error: "bad_year" };
  return { ok: true, year: y, speed: parseSimSpeed(speed ?? "") };
}

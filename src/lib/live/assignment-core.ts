import { isStaffRole, type UserRole } from "@/lib/auth/roles";
import type { StaffRole } from "@/lib/auth/staff-roles";

import { FINISH_SPLIT, isSplitCode, type Station } from "./stations";

/**
 * Přiřazení splitmakera ke stanovišti (čisté funkce). Uloženo v `mcvv_user.split_stations`
 * jako řetězec kódů ("1", "13"); starý kód "0" (stanoviště Start) se ignoruje. Admin
 * a organizer smí na všechna stanoviště, splitmaker jen na přiřazená (a jen ta, která jsou
 * v `live_stations`), ostatní role nikam.
 */

/** Kódy z uloženého řetězce: platné kódy mezičasů (bez cíle 9 a bez starého startu 0), seřazené. */
export function parseAssignment(raw: string | null | undefined): string[] {
  return [...new Set((raw ?? "").split(""))]
    .filter((code) => isSplitCode(code) && code !== FINISH_SPLIT)
    .sort();
}

/** Uložitelný řetězec (max. 8 kódů), prázdný výběr → null. */
export function formatAssignment(codes: readonly string[]): string | null {
  const value = parseAssignment(codes.join("")).join("").slice(0, 8);
  return value || null;
}

/** Výběr z formuláře omezený na nabízená stanoviště. */
export function assignmentFromForm(picked: readonly string[], stations: Station[]): string | null {
  const offered = new Set(stations.map((s) => s.code));
  return formatAssignment(picked.filter((code) => offered.has(code)));
}

/**
 * Má účet roli Mezičasy? Platí hlavní sloupec `mcvv_user.role` i grant v `mcvv_user_role`,
 * a to při zapnutém i vypnutém `permissions.v2`.
 */
export function hasSplitmakerRole(
  role: UserRole,
  grants: readonly StaffRole[] | readonly string[] = [],
): boolean {
  return role === "splitmaker" || grants.includes("splitmaker");
}

/** Stanoviště, na která smí účet zapisovat (pro /mezicasy i pro server). */
export function allowedStationsFor(
  role: UserRole,
  assigned: string | null | undefined,
  stations: Station[],
): Station[] {
  return stationsForScope(
    { all: isStaffRole(role), own: role === "splitmaker" },
    assigned,
    stations,
  );
}

/**
 * Totéž podle práv (P5, engine oprávnění): `all` = všechna stanoviště (dnes admin a pořadatel),
 * `own` = jen přiřazená (dnes splitmaker).
 */
export function stationsForScope(
  scope: { all: boolean; own: boolean },
  assigned: string | null | undefined,
  stations: Station[],
): Station[] {
  if (scope.all) return stations;
  if (!scope.own) return [];
  const codes = new Set(parseAssignment(assigned));
  return stations.filter((station) => codes.has(station.code));
}

/**
 * Které stanoviště otevřít na obrazovce Mezičasy.
 * Splitmaker má obrazovku přibitou na přiřazené stanoviště (právě jedno);
 * kdyby jich měl víc, bere se platný `?split=` nebo první přiřazené.
 * Admin/pořadatel (allStations) nemá přepínač; použije `?split=`, jinak uložené,
 * jinak první ze seznamu.
 */
export function resolveSplitStation(input: {
  allowed: readonly { code: string }[];
  allStations: boolean;
  urlCode?: string | null;
  savedCode?: string | null;
}): string | null {
  const codes = input.allowed.map((station) => station.code);
  const has = (code?: string | null): code is string => !!code && codes.includes(code);
  if (!input.allStations) {
    if (has(input.urlCode)) return input.urlCode;
    return codes[0] ?? null;
  }
  if (has(input.urlCode)) return input.urlCode;
  if (has(input.savedCode)) return input.savedCode;
  return codes[0] ?? null;
}

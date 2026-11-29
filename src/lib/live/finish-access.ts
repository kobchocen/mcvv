/**
 * Přístup ke stanicím v cíli (MD-49 bod 23): role „Cíl – stopky“ a „Cíl – čísla“
 * jsou zamčené na jednu stanici, Měření a admin mají obě.
 */
import type { StaffRole } from "@/lib/auth/staff-roles";
import type { FinishOp } from "@/lib/live/finish-core";
import type { StationKind } from "@/lib/live/finish-queue-core";

export type FinishStationAccess = "none" | StationKind | "both";

/** Role, které jako vedoucí časomíry (nebo správa) smí obě stanice. */
const BOTH_ROLES: readonly StaffRole[] = ["admin", "organizer_legacy", "timing_ops"];

export function finishStationAccess(
  grants: readonly StaffRole[],
  canUseFinish: boolean,
): FinishStationAccess {
  if (!canUseFinish) return "none";
  if (grants.some((role) => (BOTH_ROLES as readonly string[]).includes(role))) return "both";
  const watch = grants.includes("finish_watch");
  const bibs = grants.includes("finish_bibs");
  if (watch && bibs) return "both";
  if (watch) return "watch";
  if (bibs) return "bibs";
  // jiná role s právem screens.finish (odchylka) – obě stanice
  return "both";
}

/** Zamčená stanice z oprávnění, nebo typ z URL, pokud role smí obě. */
export function resolveFinishKind(
  access: FinishStationAccess,
  requested: unknown,
): StationKind | null {
  if (access === "none") return null;
  if (access === "watch" || access === "bibs") return access;
  return requested === "watch" || requested === "bibs" ? requested : null;
}

export function finishOpAllowed(access: FinishStationAccess, op: FinishOp): boolean {
  if (access === "none") return false;
  if (access === "both") return true;
  if (op.kind === "delete") return true; // typ cíle se ověří při zápisu
  if (op.kind === "punch") return access === "watch";
  if (op.kind === "bib") return access === "bibs";
  return false;
}

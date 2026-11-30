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

/** typ cílového zápisu u `kind: delete` (po lookup v DB). */
export type FinishDeleteTarget = "punch" | "bib" | "ambiguous" | "missing";

export function finishOpAllowed(
  access: FinishStationAccess,
  op: FinishOp,
  deleteTarget: FinishDeleteTarget = "missing",
): boolean {
  if (access === "none") return false;
  if (access === "both") return true;
  if (op.kind === "delete") {
    // chybějící zápis necháme do apply (outcome missing); cizí stanice je 403
    if (deleteTarget === "missing") return true;
    if (deleteTarget === "punch") return access === "watch";
    if (deleteTarget === "bib") return access === "bibs";
    return false;
  }
  if (op.kind === "edit-bib") {
    if (access !== "bibs") return false;
    if (deleteTarget === "missing") return true;
    if (deleteTarget === "bib") return true;
    return false;
  }
  if (op.kind === "punch") return access === "watch";
  if (op.kind === "bib") return access === "bibs";
  return false;
}

/** true, když dávka obsahuje smazání zápisu z cizí stanice. */
export function finishDeletesForbidden(
  access: FinishStationAccess,
  ops: readonly FinishOp[],
  targets: ReadonlyMap<string, Exclude<FinishDeleteTarget, "missing">>,
): boolean {
  return ops.some(
    (op) =>
      op.kind === "delete" && !finishOpAllowed(access, op, targets.get(op.target) ?? "missing"),
  );
}

/** true, když dávka opravuje číslo, které tato role smět nesmí (nebo to není číslo). */
export function finishEditsForbidden(
  access: FinishStationAccess,
  ops: readonly FinishOp[],
  targets: ReadonlyMap<string, Exclude<FinishDeleteTarget, "missing">>,
): boolean {
  return ops.some(
    (op) =>
      op.kind === "edit-bib" && !finishOpAllowed(access, op, targets.get(op.target) ?? "missing"),
  );
}

/**
 * Filtr role v seznamu Uživatelů (MD-49 bod 7): při permissions.v2 hledá i účty
 * s více rolemi podle grantů v `mcvv_user_role`, ne jen sloupec `mcvv_user.role`.
 */
import { isUserRole, type UserRole } from "@/lib/auth/roles";
import { isStaffRoleCode, type StaffRole } from "@/lib/auth/staff-roles";

export type UserRoleFilter = { mode: "legacy"; role: UserRole } | { mode: "v2"; role: StaffRole };

export function parseUserRoleFilter(value: unknown, v2: boolean): UserRoleFilter | undefined {
  if (typeof value !== "string" || !value) return undefined;
  if (v2) {
    return isStaffRoleCode(value) ? { mode: "v2", role: value } : undefined;
  }
  return isUserRole(value) ? { mode: "legacy", role: value } : undefined;
}

/** Prisma `where` fragment for the users list. */
export function userRoleFilterWhere(filter: UserRoleFilter | undefined): Record<string, unknown> {
  if (!filter) return {};
  if (filter.mode === "legacy") return { role: filter.role };
  return {
    roleGrants: { some: { role: filter.role } },
  };
}

/** `nesparovano=1` – jen účty bez přiřazeného běžce (`runnerId === null`). */
export function parseUnlinkedUsersFilter(value: unknown): boolean {
  return value === "1";
}

export function userUnlinkedFilterWhere(
  unlinkedOnly: boolean,
): { runnerId: null } | Record<string, never> {
  return unlinkedOnly ? { runnerId: null } : {};
}

/**
 * Query parametry filtrů seznamu uživatelů (bez flash zpráv).
 * `page` se přidá jen když je větší než 1.
 */
export function usersListFilterQuery(input: {
  role?: string;
  overeno?: string;
  q?: string;
  unlinkedOnly?: boolean;
  page?: number;
}): Record<string, string> {
  const query: Record<string, string> = {};
  if (input.role) query.role = input.role;
  if (input.overeno) query.overeno = input.overeno;
  if (input.q) query.q = input.q;
  if (input.unlinkedOnly) query.nesparovano = "1";
  if (input.page && input.page > 1) query.strana = String(input.page);
  return query;
}

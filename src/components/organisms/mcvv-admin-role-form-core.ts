/** Pomocné funkce jednoduchého výběru role (jen legacy režim bez permissions.v2). */

export function selectedRoleValue(
  currentRole: string,
  roles: readonly { value: string }[],
): string {
  return roles.some((role) => role.value === currentRole) ? currentRole : "";
}

/** Prázdná hodnota nebo beze změny se neodesílá. */
export function shouldSubmitRoleChange(selectedRole: unknown, currentRole: string): boolean {
  const role = String(selectedRole ?? "");
  return role !== "" && role !== currentRole;
}

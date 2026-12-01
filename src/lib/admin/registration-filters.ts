/**
 * Filtry seznamu přihlášek v administraci: zrušené, prázdné, k vrácení.
 */
import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export type RegistrationListFlags = {
  /** `zrusene=1` nebo filtr stavu 0. */
  includeCancelled: boolean;
  /** `prazdne=1` nebo filtr stavu 1 (Nová). */
  includeEmpty: boolean;
  /** `kvraceni=1` – odhlášky s platbou / přeplatky k vrácení. */
  refundsOnly: boolean;
  /** `nesparovano=1` – jen přihlášky s existujícím nespárovaným účtem (vč. čekající žádosti). */
  unlinkedOnly: boolean;
};

export function registrationListFlags(query: {
  stav?: string;
  zrusene?: string;
  prazdne?: string;
  kvraceni?: string;
  nesparovano?: string;
}): RegistrationListFlags {
  const statusFilter = Number.parseInt(query.stav ?? "", 10);
  const refundsOnly = query.kvraceni === "1";
  const includeCancelled =
    query.zrusene === "1" || statusFilter === ENTRY_STATUS.cancelled || refundsOnly;
  const includeEmpty = query.prazdne === "1" || statusFilter === ENTRY_STATUS.empty || refundsOnly;
  const unlinkedOnly = query.nesparovano === "1";
  return { includeCancelled, includeEmpty, refundsOnly, unlinkedOnly };
}

/**
 * Prisma podmínka na prázdné přihlášky.
 * „Včetně zrušených“ musí ukázat i zrušené bez běžců (řádky se při zrušení mažou).
 */
export function emptyLinesWhere(
  flags: RegistrationListFlags,
):
  | Record<string, never>
  | { OR: Array<{ lines: { some: object } } | { id: number } | { status: number }> } {
  if (flags.includeEmpty) return {};
  const clauses: Array<{ lines: { some: object } } | { id: number } | { status: number }> = [
    { lines: { some: {} } },
    { id: 1 },
  ];
  if (flags.includeCancelled) {
    clauses.push({ status: ENTRY_STATUS.cancelled });
  }
  return { OR: clauses };
}

export function statusWhere(
  statusFilter: number,
  includeCancelled: boolean,
):
  | { status: number }
  | { OR: Array<{ status: { not: number } } | { status: null }> }
  | Record<string, never> {
  if (Number.isFinite(statusFilter)) return { status: statusFilter };
  if (includeCancelled) return {};
  return { OR: [{ status: { not: ENTRY_STATUS.cancelled } }, { status: null }] };
}

/**
 * Filtr „k vrácení“ platí jen pro aktuální ročník, ne pro legacy data
 * (starší roky v parametru rok se ignorují).
 */
export function yearForRefundsFilter(
  selectedYear: number,
  currentYear: number,
  refundsOnly: boolean,
): number {
  return refundsOnly ? currentYear : selectedYear;
}

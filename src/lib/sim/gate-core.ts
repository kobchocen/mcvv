import { RAW_WRITE_OPERATIONS, WRITE_OPERATIONS } from "@/lib/testmode/gate-core";

/**
 * Zápisová brána simulace – čistá logika. Na rozdíl od testovacího režimu nemá žádnou
 * výjimku: v kontextu simulace neprojde zápis do žádné tabulky (ani audit) a žádný raw
 * dotaz kromě čtecího `$queryRaw`.
 */
export const SIM_BLOCKED_RAW = new Set([...RAW_WRITE_OPERATIONS, "$queryRawUnsafe"]);

export function simWriteBlocked(operation: string): boolean {
  return WRITE_OPERATIONS.has(operation) || SIM_BLOCKED_RAW.has(operation);
}

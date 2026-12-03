/**
 * Zrušení vlastní nezaplacené pozdní přihlášky z /prihlasky (čistá pravidla, bez DB).
 * Od auto-storna po lhůtě se liší tím, že se nenastavuje `autoCancelledAt` – na webu
 * se proto neukáže obrazovka „platba nedorazila včas“, ale stručná hláška a formulář
 * nové pozdní přihlášky, pokud termín ještě běží.
 */
import { emailEquals, isCancelledStatus } from "@/lib/entries/ensure-core";
import { ENTRY_STATUS } from "@/lib/entries/status-codes";
import { isPaidStatus } from "@/lib/slots/late-core";

export type OwnLateCancelDenial =
  | "unauthenticated"
  | "not_found"
  | "wrong_user"
  | "not_late"
  | "not_submitted"
  | "already_cancelled"
  | "already_paid";

export type OwnLateCancelRow = {
  email: string | null;
  status: number | null;
  slot: string | null;
  submittedAt: Date | null;
  payUntil: Date | null;
};

/**
 * Proč nelze zrušit vlastní odeslanou nezaplacenou pozdní přihlášku (`null` = lze).
 * Stejný stavový filtr jako admin `cancelLateNow`: jen `empty` / `unpaid`.
 */
export function ownLateCancelDenial(
  sessionEmail: string | null | undefined,
  row: OwnLateCancelRow | null,
): OwnLateCancelDenial | null {
  if (!sessionEmail?.trim()) return "unauthenticated";
  if (!row) return "not_found";
  if (!emailEquals(row.email, sessionEmail)) return "wrong_user";
  if (row.slot !== "late") return "not_late";
  if (!row.submittedAt || !row.payUntil) return "not_submitted";
  if (isCancelledStatus(row.status)) return "already_cancelled";
  if (isPaidStatus(row.status) || row.status === ENTRY_STATUS.partial) return "already_paid";
  if (row.status !== ENTRY_STATUS.empty && row.status !== ENTRY_STATUS.unpaid) {
    return "already_paid";
  }
  return null;
}

/** Zrušená pozdní přihláška po lhůtě (obrazovka „platba nedorazila včas“). */
export function isLateDeadlineCancel(row: {
  slot: string | null;
  autoCancelledAt: Date | null;
  payUntil: Date | null;
}): boolean {
  return row.slot === "late" && row.autoCancelledAt != null && row.payUntil != null;
}

/**
 * Text ve flash notice u zrušených přihlášek, které nejsou na obrazovce po lhůtě.
 * `late_user` = odeslaná pozdní přihláška zrušená uživatelem (nebo adminem před lhůtou).
 */
export function myEntryCancelledNoticeKind(row: {
  slot: string | null;
  autoCancelledAt: Date | null;
  payUntil: Date | null;
}): "late_draft" | "late_user" | "default" {
  if (row.slot === "late" && row.autoCancelledAt && !row.payUntil) return "late_draft";
  if (row.slot === "late" && !row.autoCancelledAt && row.payUntil) return "late_user";
  return "default";
}

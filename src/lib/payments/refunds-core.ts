import { ENTRY_STATUS } from "@/lib/entries/status-codes";

export type RefundKind = "cancelled" | "empty" | "overpay";

export function refundKind(input: { status: number | null; lineCount: number }): RefundKind {
  if (input.status === ENTRY_STATUS.cancelled) return "cancelled";
  if (input.lineCount === 0) return "empty";
  return "overpay";
}

export function refundStatusLabel(status: number | null, locale: "cs" | "en" = "cs"): string {
  const cs: Record<number, string> = {
    0: "Zrušená",
    1: "Nová",
    2: "Nezaplacená",
    3: "Zaplacená",
    4: "Přeplacená",
    5: "Potvrzená",
    6: "Částečně zaplacená",
  };
  const en: Record<number, string> = {
    0: "Cancelled",
    1: "New",
    2: "Unpaid",
    3: "Paid",
    4: "Overpaid",
    5: "Confirmed",
    6: "Partially paid",
  };
  const map = locale === "en" ? en : cs;
  return status != null && status in map ? map[status]! : "—";
}

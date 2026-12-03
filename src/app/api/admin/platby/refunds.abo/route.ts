import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE } from "@/lib/http/no-store";
import { currentRaceYear } from "@/lib/entries/year";
import { refundsAbo } from "@/lib/payments/refund-export";
import { loadEntryRefunds, toRefundExportRows } from "@/lib/payments/refunds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ABO typ 1501 pro hromadný příkaz Fio (KPC). Řádky bez protiúčtu se vynechají. */
export async function GET(): Promise<Response> {
  const access = await sectionRouteAccess("entries.payments", "read");
  if (!access.ok) return access.response;
  const { year } = await currentRaceYear();
  const rows = toRefundExportRows(await loadEntryRefunds(year), "cs");
  const { abo, skipped } = refundsAbo(rows);
  const stamp = new Date().toISOString().slice(0, 10);
  // Čisté ASCII je bytově shodné ve Windows-1250 i UTF-8; Fio vyžaduje Windows-1250.
  const body = Buffer.from(abo || "UHL1\r\n", "ascii");
  return new Response(body, {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/plain; charset=windows-1250",
      "Content-Disposition": `attachment; filename="refunds-${stamp}.abo"`,
      "X-Content-Type-Options": "nosniff",
      "X-Refunds-Abo-Skipped": String(skipped),
    },
  });
}

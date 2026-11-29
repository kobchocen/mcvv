import { sectionRouteAccess } from "@/lib/admin/access";
import { NO_STORE } from "@/lib/http/no-store";
import { currentRaceYear } from "@/lib/entries/year";
import { refundsCsv } from "@/lib/payments/refund-export";
import { loadEntryRefunds, toRefundExportRows } from "@/lib/payments/refunds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV odhlášek a přeplatků k vrácení. */
export async function GET(): Promise<Response> {
  const access = await sectionRouteAccess("entries.payments", "read");
  if (!access.ok) return access.response;
  const { year } = await currentRaceYear();
  const rows = toRefundExportRows(await loadEntryRefunds(year), "cs");
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(refundsCsv(rows), {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="refunds-${stamp}.csv"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

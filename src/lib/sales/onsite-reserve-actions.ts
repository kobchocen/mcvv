"use server";

import { revalidatePath } from "next/cache";

import { requireSection } from "@/lib/admin/access";
import { writeAudit } from "@/lib/audit/log";
import { currentRaceYear } from "@/lib/entries/year";

import { loadReserve, saveReserve, validReserveTotal } from "./onsite-reserve";

/**
 * Admin → Tisk čísel: vygeneruje / přegeneruje rezervní čísla pro dohlášky na místě podle
 * celkového počtu. Změna už existující rezervy vyžaduje potvrzení (`confirm=1`); použitá čísla
 * rezervy zůstávají vždy.
 */
export async function saveOnsiteReserveAction(formData: FormData): Promise<void> {
  const session = await requireSection("startlist.print", "write");
  const total = validReserveTotal(formData.get("total"));
  if (total === null) return;
  const { year } = await currentRaceYear();
  const existing = await loadReserve(year);
  if (existing && existing.total !== total && formData.get("confirm") !== "1") return;
  const preview = await saveReserve(year, total);
  await writeAudit({
    actor: { id: session.id, email: session.email, role: session.role },
    action: "startlist.reserve_set",
    target: `startlist:${year}`,
    detail: {
      year,
      total,
      previousTotal: existing?.total ?? null,
      bibs: preview.planned.bibs,
      dropped: preview.planned.dropped,
      short: preview.planned.short,
    },
  });
  revalidatePath("/[locale]/admin/tisk", "page");
}

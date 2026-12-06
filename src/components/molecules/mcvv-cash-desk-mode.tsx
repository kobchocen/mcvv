import { getTranslations } from "next-intl/server";

import type { DeskMode } from "@/lib/sales/desk-mode-core";

/**
 * Pruh režimu Pokladny (A1): TEST během testovacího režimu, zámek mimo den závodu.
 * V den závodu nic.
 */
export async function McvvCashDeskMode({ mode }: Readonly<{ mode: DeskMode }>) {
  if (mode.kind === "live" && !mode.afterRace) return null;
  const t = await getTranslations("CashDesk");
  if (mode.kind === "live") {
    return (
      <p
        role="status"
        className="border border-amber-500/60 bg-amber-500/10 p-3 text-sm font-semibold"
        data-testid="cash-desk-after-race"
      >
        {t("deskAfterRace", { year: mode.year })}
      </p>
    );
  }
  if (mode.kind === "test") {
    return (
      <p
        role="status"
        className="bg-amber-500 px-3 py-2 text-sm font-bold text-black"
        data-testid="cash-desk-test"
      >
        {t(mode.writable ? "deskTest" : "deskTestEnded", { year: mode.year })}
      </p>
    );
  }
  const date = mode.raceDate ? mode.raceDate.toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "–";
  return (
    <p
      role="status"
      className="border border-red-500/60 bg-red-500/10 p-3 text-sm font-semibold text-red-700 dark:text-red-300"
      data-testid="cash-desk-locked"
    >
      {t("deskLocked", { date })}
    </p>
  );
}

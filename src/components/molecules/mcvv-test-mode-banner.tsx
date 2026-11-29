import { getTranslations } from "next-intl/server";

import type { Locale } from "@/i18n/routing";

/**
 * Banner TEST na interních obrazovkách dne závodu, když běží testovací režim B+. Terénní
 * obrazovky (`showLock`) navíc ukážou, že mimo den závodu a mimo test se nic neuloží (A2).
 */
export async function McvvTestModeBanner({
  locale,
  ctx,
  showLock = false,
  className = "",
}: Readonly<{
  locale: Locale;
  ctx: { year: number; testRunId?: number; liveLocked?: boolean; raceDate?: Date | null };
  showLock?: boolean;
  className?: string;
}>) {
  const locked = showLock && ctx.testRunId == null && ctx.liveLocked === true;
  if (ctx.testRunId == null && !locked) return null;
  const t = await getTranslations({ locale, namespace: "LiveResults" });
  if (locked) {
    const date = ctx.raceDate ? ctx.raceDate.toLocaleDateString("cs-CZ", { timeZone: "UTC" }) : "–";
    return (
      <p
        role="status"
        className={`bg-red-700 px-4 py-2 text-center text-sm font-bold text-white ${className}`}
        data-testid="live-locked-banner"
      >
        {t("liveLocked", { date })}
      </p>
    );
  }
  return (
    <p
      role="status"
      className={`bg-amber-500 px-4 py-2 text-center text-sm font-bold text-black ${className}`}
      data-testid="testmode-banner"
    >
      {t("testModeBanner", { year: ctx.year })}
    </p>
  );
}

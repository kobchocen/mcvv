"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { formatRemaining, SIM_ADMIN_PATH, type SimClient } from "@/lib/sim/client-core";
import { virtualNowMs } from "@/lib/sim/token-core";

const clockFormat = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Prague",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/**
 * Rámeček obrazovky v zpětné simulaci: stálý pruh „SIMULACE – ročník X“ (zrychlení,
 * simulovaný čas, zbývá do konce, odkaz zpět) a po konci simulace místo obrazovky hláška
 * „Simulace skončila“ (obrazovka se odmontuje, polling se zastaví).
 */
export function McvvSimFrame({ sim, children }: { sim: SimClient; children: ReactNode }) {
  const t = useTranslations("Simulation");
  const back = useSimBackHref();
  const [now, setNow] = useState(() => sim.t0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, []);
  if (now >= sim.e) return <McvvSimEnded state="ended" year={sim.year} />;
  return (
    <>
      <div
        role="status"
        data-testid="sim-banner"
        data-sim-year={sim.year}
        className="pointer-events-none fixed inset-x-0 top-0 z-[1000] flex h-6 items-center justify-center gap-3 bg-amber-400/95 px-3 text-xs font-bold tracking-wide text-black uppercase shadow"
      >
        <span>{t("banner", { year: sim.year })}</span>
        <span data-testid="sim-speed">{t("speed", { speed: sim.s })}</span>
        <span data-testid="sim-clock" className="tabular-nums">
          {t("clock", { time: clockFormat.format(virtualNowMs(sim, now)) })}
        </span>
        <span className="tabular-nums">
          {t("remaining", { left: formatRemaining(sim.e - now) })}
        </span>
        <a href={back} className="pointer-events-auto underline normal-case" data-testid="sim-back">
          {t("back")}
        </a>
      </div>
      {children}
    </>
  );
}

/** Stránka Simulace v administraci (s jazykem). */
function useSimBackHref(): string {
  return "/" + useLocale() + SIM_ADMIN_PATH;
}

/** Simulace skončila / odkaz neplatí / bez oprávnění – celá obrazovka. */
export function McvvSimEnded({
  state,
  year,
}: {
  state: "ended" | "invalid" | "forbidden";
  year?: number;
}) {
  const t = useTranslations("Simulation");
  const back = useSimBackHref();
  return (
    <main className="min-h-screen bg-race-deep px-4 py-16 text-foreground" data-testid="sim-ended">
      <div className="mx-auto max-w-md" data-sim-state={state}>
        <p className="text-xs font-bold tracking-wide text-amber-400 uppercase">
          {year ? t("banner", { year }) : t("eyebrow")}
        </p>
        <h1 className="mt-2 font-display text-2xl font-bold">{t(state + "Title")}</h1>
        <p className="mt-3 text-sm text-race-muted">{t(state + "Text", { year: year ?? "" })}</p>
        <a
          href={back}
          className="mt-6 inline-block text-sm font-medium text-race-accent hover:underline"
          data-testid="sim-back"
        >
          {t("back")}
        </a>
      </div>
    </main>
  );
}

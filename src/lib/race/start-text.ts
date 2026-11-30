import { formatStartClock } from "@/lib/date/race-schedule";

import type { StartModel } from "./start-time";

/**
 * Oficiální zveřejněný rozpis 34. ročníku (2026). Závazný dokument — nemění se úpravou
 * termínů v adminu (prodloužení přihlášek je bonus jinde: přihlášky, Návod, startovka).
 * Od 2027 se Rozpis bere z nastavení ročníku, ne z dodatečných změn slotů po zveřejnění.
 */
export const ROZPIS_2026_SCHEDULE = {
  year: 2026,
  zeroSeconds: 10 * 3600 + 15 * 60,
  intervalSeconds: 15,
  officeOpensS: 9 * 3600,
  onsiteUntilS: 9 * 3600 + 45 * 60,
} as const;

/**
 * Parametry veřejných textů o startu: čas nuly a interval z modelu ročníku, otevření závodní
 * kanceláře a konec přihlášek na místě z nastavení ročníku (výchozí 9:00 / 9:45).
 */
export type StartTextParams = {
  startTime: string;
  interval: string;
  officeOpens: string;
  onsiteUntil: string;
};

export function startTextParams(
  model: Pick<StartModel, "zeroSeconds" | "intervalSeconds">,
  raceDay: { officeOpensS: number; onsiteUntilS: number } = {
    officeOpensS: 9 * 3600,
    onsiteUntilS: 9 * 3600 + 45 * 60,
  },
) {
  return {
    startTime: formatStartClock(model.zeroSeconds),
    interval: String(model.intervalSeconds),
    officeOpens: formatStartClock(raceDay.officeOpensS),
    onsiteUntil: formatStartClock(raceDay.onsiteUntilS),
  } satisfies StartTextParams;
}

/**
 * Časy pro stránku Rozpis (`/program`). Ročník 2026 drží zveřejněný rozpis i poté,
 * co se v adminu změní slot na místě nebo nula. Novější ročníky berou nastavení ročníku.
 */
export function rozpisStartTextParams(
  editionYear: number,
  model: Pick<StartModel, "zeroSeconds" | "intervalSeconds">,
  raceDay?: { officeOpensS: number; onsiteUntilS: number },
) {
  if (editionYear === ROZPIS_2026_SCHEDULE.year) {
    return startTextParams(
      {
        zeroSeconds: ROZPIS_2026_SCHEDULE.zeroSeconds,
        intervalSeconds: ROZPIS_2026_SCHEDULE.intervalSeconds,
      },
      {
        officeOpensS: ROZPIS_2026_SCHEDULE.officeOpensS,
        onsiteUntilS: ROZPIS_2026_SCHEDULE.onsiteUntilS,
      },
    );
  }
  return startTextParams(model, raceDay);
}

/**
 * Doplní `{startTime}` / `{interval}` (a další zadané klíče) do obsahu z `t.raw()` – texty
 * úvodní stránky a Rozpisu nesmí mít natvrdo 10:15 a 15 s. Neznámé `{…}` zůstávají beze změny.
 */
export function fillPlaceholders<T>(value: T, params: Readonly<Record<string, string>>): T {
  if (typeof value === "string") {
    return value.replace(/\{(\w+)\}/g, (whole, key: string) =>
      Object.hasOwn(params, key) ? (params[key] as string) : whole,
    ) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => fillPlaceholders(item, params)) as T;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fillPlaceholders(item, params)]),
    ) as T;
  }
  return value;
}

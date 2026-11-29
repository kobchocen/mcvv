import { prisma } from "@/lib/db/client";
import { currentRaceYear } from "@/lib/entries/year";
import { raceStartFor } from "@/lib/race/phase";
import { organizerShiftSeconds } from "@/lib/race/start-time";

import { DEFAULT_DNS_GRACE_FALLBACK_S, DEFAULT_DNS_GRACE_S } from "./online-results-core";
import { durationFromSetting, startOffsetLimitFromSetting } from "./splits-screen-core";
import {
  LIVE_PUBLIC_SPLITS_MAX_KEY,
  LIVE_STATIONS_KEY,
  parsePublicMax,
  parseStations,
  PUBLIC_OUTPUT_SLOTS,
  publicStations,
  type Station,
} from "./stations";

export const LIVE_ZERO_OVERRIDE_KEY = "live_zero_override";
/** Práh odchylky na Startu v sekundách (#187, Q80); chybí → 2 min. */
export const LIVE_START_OFFSET_LIMIT_KEY = "live_start_offset_limit";
/** Online výsledky: lhůta DNS po plánovaném startu v sekundách (Q114); chybí → 5 min. */
export const LIVE_DNS_GRACE_KEY = "live_dns_grace";
/** Online výsledky: lhůta DNS, když ročník / test nemá žádný záznam Startu (Q113); chybí → 30 min. */
export const LIVE_DNS_GRACE_FALLBACK_KEY = "live_dns_grace_fallback";

export type RaceContext = {
  year: number;
  /** Nula závodu (start čísla 1 a prvního čísla 2. startu, `secondStartFrom`). */
  zero: Date;
  /** Interval mezi čísly z modelu ročníku (st_interval, výchozí 15 s). */
  intervalS: number;
  /** První číslo 2. startu z modelu ročníku (st_druhy_od, výchozí 601) – hranice koridorů a výpočet startovních časů ve všech živých modulech. */
  secondStartFrom: number;
  /** Posun nuly pořadatelů vůči nule ročníku (7:45 − 10:15 = −9 000). #382 */
  organizerShiftSeconds: number;
  /** Nula je přepsaná pro zkoušku nanečisto. */
  zeroOverridden: boolean;
  /** Skutečná nula ročníku (den závodu v nulový čas ročníku st_nula_s, výchozí 10:15) bez ohledu na zkušební nulu. */
  officialZero: Date;
  raceDate: Date | null;
  /** Práh „víc než … před / po plánu“ na Startu (sekundy). */
  startLimitS: number;
  /** Lhůta DNS online výsledků (sekundy), když existuje aspoň jeden záznam Startu. */
  dnsGraceS: number;
  /** Lhůta DNS online výsledků (sekundy) bez jediného záznamu Startu. */
  dnsGraceFallbackS: number;
  /** Běží testovací režim B+ (rok = stínový 9026, nula = nula testu). */
  testRunId?: number;
  /** Test skončil (T+3h) – zápisy jsou zamčené. */
  testReadOnly?: boolean;
  /**
   * Terénní zápisy dne závodu (mezičasy, Start, předstart, cíl) zamčené (A2): mimo den závodu
   * a mimo testovací režim. Nastavuje jen `getLiveRaceContext()`.
   */
  liveLocked?: boolean;
};

/** ISO s offsetem nebo prázdné; nesmysl → null. */
export function parseZeroOverride(raw: string | null | undefined): Date | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function getRaceContext(): Promise<RaceContext> {
  const current = await currentRaceYear();
  const model = current.startModel;
  const settings = await prisma.setting.findMany({
    where: {
      key: {
        in: [
          LIVE_ZERO_OVERRIDE_KEY,
          LIVE_START_OFFSET_LIMIT_KEY,
          LIVE_DNS_GRACE_KEY,
          LIVE_DNS_GRACE_FALLBACK_KEY,
        ],
      },
    },
    select: { key: true, text: true },
  });
  const setting = (key: string) => settings.find((row) => row.key === key)?.text;
  const overrideZero = parseZeroOverride(setting(LIVE_ZERO_OVERRIDE_KEY));
  const officialZero = raceStartFor(current.raceDate, current.year, model.zeroSeconds);
  return {
    year: current.year,
    zero: overrideZero ?? officialZero,
    officialZero,
    intervalS: model.intervalSeconds,
    secondStartFrom: model.secondStartFrom,
    organizerShiftSeconds: organizerShiftSeconds(model),
    zeroOverridden: overrideZero !== null,
    raceDate: current.raceDate,
    startLimitS: startOffsetLimitFromSetting(setting(LIVE_START_OFFSET_LIMIT_KEY)),
    dnsGraceS: durationFromSetting(setting(LIVE_DNS_GRACE_KEY), DEFAULT_DNS_GRACE_S),
    dnsGraceFallbackS: durationFromSetting(
      setting(LIVE_DNS_GRACE_FALLBACK_KEY),
      DEFAULT_DNS_GRACE_FALLBACK_S,
    ),
  };
}

export async function getStations(): Promise<Station[]> {
  const row = await prisma.setting.findUnique({
    where: { key: LIVE_STATIONS_KEY },
    select: { text: true },
  });
  return parseStations(row?.text);
}

/** Nastavený strop veřejných mezičasů (#316, výchozí 3). */
export async function getPublicSplitsMax(): Promise<number> {
  const row = await prisma.setting.findUnique({
    where: { key: LIVE_PUBLIC_SPLITS_MAX_KEY },
    select: { text: true },
  });
  return parsePublicMax(row?.text);
}

/**
 * Mezičasy pro veřejné výstupy (živé výsledky, tabule, speaker): veřejné podle pozice, nejvýš
 * nastavený strop a nejvýš tolik, kolik výstupy umí (M1, M2).
 */
export async function getPublicStations(): Promise<Station[]> {
  const [stations, max] = await Promise.all([getStations(), getPublicSplitsMax()]);
  return publicStations(stations, Math.min(max, PUBLIC_OUTPUT_SLOTS));
}

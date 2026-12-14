import { prisma } from "@/lib/db/client";
import { DEFAULT_DNS_GRACE_FALLBACK_S, DEFAULT_DNS_GRACE_S } from "@/lib/live/online-results-core";
import {
  getPublicSplitsMax,
  getStations,
  LIVE_DNS_GRACE_FALLBACK_KEY,
  LIVE_DNS_GRACE_KEY,
} from "@/lib/live/race-context";
import { loadRecordBaselines } from "@/lib/live/records-live";
import { durationFromSetting } from "@/lib/live/splits-screen-core";
import { FINISH_SPLIT } from "@/lib/live/stations";
import { raceStartFor } from "@/lib/race/phase";
import { yearStartEntries } from "@/lib/race/roster";
import { organizerShiftSeconds, startModelFromEdition } from "@/lib/race/start-time";

import { runInSimContext } from "./context";
import type { SimRaw } from "./snapshot-core";
import { simStations } from "./stations-core";
import { SIM_MAX_YEAR, SIM_MIN_YEAR } from "./token-core";

/**
 * Data zpětné simulace z DB – jen čtení, celé v kontextu simulace (zápisová brána odmítne
 * jakýkoli zápis). Ročník = startovka (`yearStartEntries`: od 2026 přihlášky, starší archiv
 * `mcvv_start`), všechny mezičasy a cíle, záznamy Startu a DNF, model startu ročníku.
 */

/** Ročníky s aspoň jedním cílovým časem, od nejnovějšího (stínový ročník testu ne). */
export async function simAvailableYears(): Promise<number[]> {
  return runInSimContext({ year: 0 }, async () => {
    const rows = await prisma.split.groupBy({
      by: ["year"],
      where: {
        split: FINISH_SPLIT,
        time: { gte: 0 },
        year: { gte: SIM_MIN_YEAR, lte: SIM_MAX_YEAR },
      },
      orderBy: { year: "desc" },
    });
    return rows.map((row) => row.year);
  });
}

/** Surová data ročníku pro simulaci; bez jediného cíle null. */
export async function loadSimRaw(year: number): Promise<SimRaw | null> {
  return runInSimContext({ year }, async () => {
    const edition = await prisma.edition.findFirst({
      where: {
        date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      },
      orderBy: { id: "desc" },
      select: {
        date: true,
        startZeroSeconds: true,
        startInterval: true,
        organizerZeroSeconds: true,
        secondStartFrom: true,
      },
    });
    const model = startModelFromEdition(edition, year);
    const [categories, entries, splits, startChecks, dnf, configured, publicMax, settings] =
      await Promise.all([
        prisma.category.findMany({
          orderBy: { sort: "asc" },
          select: { id: true, name: true, sex: true, age: true },
        }),
        yearStartEntries(year),
        prisma.split.findMany({ where: { year }, select: { bib: true, split: true, time: true } }),
        prisma.startCheck.findMany({ where: { year }, select: { bib: true, createdAt: true } }),
        prisma.dnfMark.findMany({ where: { year }, select: { bib: true, createdAt: true } }),
        getStations(),
        getPublicSplitsMax(),
        prisma.setting.findMany({
          where: { key: { in: [LIVE_DNS_GRACE_KEY, LIVE_DNS_GRACE_FALLBACK_KEY] } },
          select: { key: true, text: true },
        }),
      ]);
    if (!splits.some((s) => s.split === FINISH_SPLIT && s.time >= 0)) return null;
    const baselines = await loadRecordBaselines(year);
    const setting = (key: string) => settings.find((row) => row.key === key)?.text;
    return {
      year,
      zeroMs: raceStartFor(edition?.date, year, model.zeroSeconds).getTime(),
      intervalS: model.intervalSeconds,
      secondStartFrom: model.secondStartFrom,
      organizerShiftSeconds: organizerShiftSeconds(model),
      categories,
      entries: entries.map((e) => ({
        bib: e.bib,
        name: e.runnerName.trim(),
        cat: e.categoryId,
        runnerId: e.runnerId,
        club: { id: e.clubId, name: e.clubName },
      })),
      splits,
      startChecks: startChecks.map((s) => ({ bib: s.bib, at: s.createdAt.getTime() })),
      dnf: dnf.map((d) => ({ bib: d.bib, at: d.createdAt.getTime() })),
      stations: simStations(configured, splits, publicMax),
      baselines,
      dnsGraceS: durationFromSetting(setting(LIVE_DNS_GRACE_KEY), DEFAULT_DNS_GRACE_S),
      dnsGraceFallbackS: durationFromSetting(
        setting(LIVE_DNS_GRACE_FALLBACK_KEY),
        DEFAULT_DNS_GRACE_FALLBACK_S,
      ),
    };
  });
}

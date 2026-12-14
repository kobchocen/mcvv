/**
 * Snímky zpětné simulace – čistá logika bez DB. Ze surových dat ročníku (startovka, všechny
 * mezičasy a cíle, záznamy Startu a DNF) sestaví ve virtuálním čase `nowS` stejný snímek, jaký
 * by ve skutečném závodě v tu chvíli poslal server: speaker (`SpeakerSnapshot`) a online
 * výsledky / resultboard (`OnlineSnapshot`). Čas na stanici je vidět, až když
 * `plánovaný start + čas ≤ teď` – přesně jako průběh v závodě; nic se nepřepočítává.
 */
import {
  categoryShort,
  categorySlugs,
  clubDictionary,
  effectiveDnsGrace,
  type OnlineRunner,
  type OnlineSnapshot,
} from "@/lib/live/online-results-core";
import { liveRecordMarks, type RecordBaselines } from "@/lib/live/records-live-core";
import type {
  SpeakerCategory,
  SpeakerInternalPoint,
  SpeakerRunner,
  SpeakerSnapshot,
} from "@/lib/live/speaker-core";
import { startInstant } from "@/lib/live/start-time";
import { FINISH_SPLIT, type Station } from "@/lib/live/stations";
import { attachVirtualSplits } from "@/lib/live/virtual-splits-core";

import type { SimStations } from "./stations-core";
import { SIM_TAIL_S } from "./token-core";

export type SimEntry = {
  bib: number;
  name: string;
  /** Id kategorie. */
  cat: string;
  /** `cis_bezec.id` – jen na serveru (traťové rekordy), klientovi se neposílá. */
  runnerId: string;
  club: { id: string; name: string | null } | null;
};

/** Surová data ročníku pro simulaci (jen čtení z DB, viz `data.ts`). */
export type SimRaw = {
  year: number;
  /** Skutečná nula ročníku v den závodu (epoch ms) = virtuální nula simulace. */
  zeroMs: number;
  intervalS: number;
  secondStartFrom: number;
  /** Posun nuly pořadatelů vůči nule ročníku (od 2026 typicky −9 000 s). */
  organizerShiftSeconds: number;
  categories: (SpeakerCategory & { age: number })[];
  entries: SimEntry[];
  /** Všechny mezičasy a cíle ročníku (čas od plánovaného startu v s). */
  splits: { bib: number; split: string; time: number }[];
  /** Záznamy Startu (okamžik zápisu, epoch ms) – jen ročníky s evidencí startu. */
  startChecks: { bib: number; at: number }[];
  /** DNF (okamžik označení, epoch ms). */
  dnf: { bib: number; at: number }[];
  stations: SimStations;
  /**
   * Poměry mezičas/cíl veřejných bodů (M1–M3) pro virtuální mezičasy řazení – stejné jako
   * živé výstupy (#588); null = bez poměru.
   */
  ratios: (number | null)[];
  baselines: RecordBaselines;
  dnsGraceS: number;
  dnsGraceFallbackS: number;
};

export type SimRunner = SimEntry & {
  /** Plánovaný start (epoch s) podle čísla a modelu startu ročníku (vč. nuly pořadatelů). */
  start: number;
  /** Čas od startu podle kódu splitu (jen nezáporné). */
  times: Map<string, number>;
};

export type SimPrepared = { raw: SimRaw; runners: SimRunner[] };

/** Startovka s plánovanými starty a časy – jednou na načtení ročníku. */
export function prepareSim(raw: SimRaw): SimPrepared {
  const known = new Set(raw.categories.map((c) => c.id));
  // jedno číslo = jeden řádek (stejně jako živé výstupy)
  const byBib = new Map<number, SimEntry>();
  for (const e of [...raw.entries].sort((a, b) => a.bib - b.bib)) {
    if (e.bib > 0 && known.has(e.cat) && !byBib.has(e.bib)) byBib.set(e.bib, e);
  }
  const times = new Map<number, Map<string, number>>();
  for (const s of raw.splits) {
    if (s.time < 0 || !byBib.has(s.bib)) continue;
    const row = times.get(s.bib) ?? new Map<string, number>();
    row.set(s.split, s.time);
    times.set(s.bib, row);
  }
  const zero = new Date(raw.zeroMs);
  const runners = [...byBib.values()].map((e) => ({
    ...e,
    start: Math.round(
      startInstant(
        zero,
        e.bib,
        raw.intervalS,
        raw.secondStartFrom,
        raw.organizerShiftSeconds,
      ).getTime() / 1000,
    ),
    times: times.get(e.bib) ?? new Map<string, number>(),
  }));
  return { raw, runners };
}

/** Virtuální konec (epoch ms): doběh posledního + 5 min; bez jediného cíle null. */
export function simVirtualEndMs(prep: SimPrepared): number | null {
  let last: number | null = null;
  for (const r of prep.runners) {
    const fin = r.times.get(FINISH_SPLIT);
    if (fin == null) continue;
    const at = r.start + fin;
    if (last === null || at > last) last = at;
  }
  return last === null ? null : (last + SIM_TAIL_S) * 1000;
}

/** Čas na stanici, jen když už ve virtuálním čase proběhl. */
function timeAt(r: SimRunner, code: string | undefined, nowS: number): number | null {
  if (code === undefined) return null;
  const t = r.times.get(code);
  return t != null && r.start + t <= nowS ? t : null;
}

type Base = { runner: SimRunner; row: SpeakerRunner };

function baseRows(prep: SimPrepared, nowS: number): Base[] {
  const pub: readonly Station[] = prep.raw.stations.public;
  const hasM3 = pub.length >= 3;
  const plain = prep.runners.map((runner) => ({
    runner,
    row: {
      bib: runner.bib,
      name: runner.name,
      cat: runner.cat,
      start: runner.start,
      m1: timeAt(runner, pub[0]?.code, nowS),
      m2: timeAt(runner, pub[1]?.code, nowS),
      ...(hasM3 ? { m3: timeAt(runner, pub[2]?.code, nowS) } : {}),
      fin: timeAt(runner, FINISH_SPLIT, nowS),
    } as SpeakerRunner,
  }));
  // Virtuální mezičasy jen pro řazení (doběhlí bez mezičasu, typicky pořadatelé) – jako živě.
  const rows = attachVirtualSplits(
    plain.map((p) => p.row),
    prep.raw.ratios,
  );
  return plain.map((p, i) => ({ runner: p.runner, row: rows[i] }));
}

function shared(prep: SimPrepared, rows: Base[]) {
  const { raw } = prep;
  const tr = liveRecordMarks(
    rows.map(({ runner, row }) => ({ ...row, runnerId: runner.runnerId })),
    raw.categories,
    raw.baselines,
    raw.year,
  );
  const { clubs, indexOf } = clubDictionary(rows.map(({ runner }) => runner.club ?? undefined));
  return {
    tr,
    clubs,
    indexOf,
    pts: raw.stations.public.map((s) => s.label),
    pp: raw.stations.public.map((s) => s.position ?? null),
  };
}

/** Snímek obrazovky speakera ve virtuálním čase `nowS` (epoch s). */
export function buildSimSpeaker(prep: SimPrepared, nowS: number): SpeakerSnapshot {
  const rows = baseRows(prep, nowS);
  const { tr, clubs, indexOf, pts, pp } = shared(prep, rows);
  const ixPts: SpeakerInternalPoint[] = prep.raw.stations.internal.map((s) => ({
    c: s.code,
    l: s.label,
    p: s.position ?? null,
  }));
  return {
    year: prep.raw.year,
    test: false,
    categories: prep.raw.categories.map((c) => ({ id: c.id, name: c.name, sex: c.sex })),
    runners: rows.map(({ runner, row }) => {
      const ix = ixPts.flatMap((p) => {
        const t = timeAt(runner, p.c, nowS);
        return t === null ? [] : [{ c: p.c, t }];
      });
      return { ...row, club: indexOf(runner.club ?? undefined), ...(ix.length ? { ix } : {}) };
    }),
    clubs,
    tr,
    pts,
    pp,
    ...(ixPts.length ? { ixPts } : {}),
  };
}

/**
 * Snímek online výsledků / resultboardu ve virtuálním čase `nowS` (okno vždy otevřené).
 * Start potvrzen: záznam Startu zapsaný do `teď`; ročník bez evidence startu (starší) bere
 * za odstartované každého, kdo už měl startovat a má v datech aspoň jeden čas (ostatní po
 * lhůtě spadnou do DNS jako ve skutečnosti). DNF až od okamžiku označení.
 */
export function buildSimOnline(prep: SimPrepared, nowS: number): OnlineSnapshot {
  const { raw } = prep;
  const rows = baseRows(prep, nowS);
  const { tr, clubs, indexOf, pts, pp } = shared(prep, rows);
  const nowMs = nowS * 1000;
  const evidence = raw.startChecks.length > 0;
  const startedBibs = new Set(raw.startChecks.filter((s) => s.at <= nowMs).map((s) => s.bib));
  const dnf = new Set(raw.dnf.filter((d) => d.at <= nowMs).map((d) => d.bib));
  const slugs = categorySlugs(raw.categories);
  const runners: OnlineRunner[] = rows.map(({ runner, row }) => ({
    ...row,
    started: evidence ? startedBibs.has(runner.bib) : runner.start <= nowS && runner.times.size > 0,
    late: null,
    club: indexOf(runner.club ?? undefined),
    ...(dnf.has(runner.bib) ? { dnf: true } : {}),
  }));
  return {
    year: raw.year,
    dnsGraceS: effectiveDnsGrace(
      evidence ? startedBibs.size > 0 : true,
      raw.dnsGraceS,
      raw.dnsGraceFallbackS,
    ),
    categories: raw.categories.map((c, i) => ({
      id: c.id,
      name: c.name,
      sex: c.sex,
      slug: slugs[i],
      short: categoryShort(c.name),
    })),
    runners,
    tr,
    clubs,
    window: "open",
    pts,
    pp,
    ...(dnf.size > 0 ? { dnf: [...dnf].sort((a, b) => a - b) } : {}),
  };
}

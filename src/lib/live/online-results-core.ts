/**
 * Veřejné online výsledky (náhrada OFeed) – čistá logika bez DB a prohlížečových API.
 *
 * Řazení, pořadí, ✓ konečné, virtuální pořadí a zvýraznění nových záznamů jsou 1:1 ze
 * speakeru (`speaker-core.ts`, #188); tady je jen to, co online výsledky přidávají: celá
 * kategorie místo top 10, sekce „odstartovali bez mezičasu“ / „čekají na start“ / DNS,
 * pozdní start a ztráta na vítěze. Všechno, co závisí na „teď“, počítá prohlížeč každou
 * sekundu. Časy jsou vždy od plánovaného startu ze startovky (Q115), i u pozdního startu.
 */

import { clubIdSlug, clubKey, isNoClub } from "@/lib/clubs/core";

import type { OnlineClub } from "./follow-core";
import type { TrMark } from "./records-live-core";
import { officialResultsPath, type LiveWindowState } from "@/lib/race/official-core";
import {
  categoryState,
  hasRecord,
  lastPoint,
  normalizeSearch,
  virtualRank,
  type PointKey,
  type ShownRow,
  type SpeakerCategory,
  type SpeakerRunner,
} from "./speaker-core";

/** Lhůta DNS (Q114): bez záznamu startu i mezičasu tak dlouho po plánovaném startu → DNS. */
export const DEFAULT_DNS_GRACE_S = 5 * 60;
/** Záložní lhůta DNS (Q113): ročník / test, kde zatím není žádný záznam stanice Start. */
export const DEFAULT_DNS_GRACE_FALLBACK_S = 30 * 60;

export type OnlineRunner = SpeakerRunner & {
  /** Číslo má záznam stanice Start (`mcvv_start_check`). */
  started: boolean;
  /**
   * Pozdní start: o kolik sekund později než plán číslo odstartovalo, jen když je to nad
   * prahem odchylky na Startu (#228); jinak null. Čas se přesto počítá od plánu (Q115).
   */
  late: number | null;
  /** Index do `OnlineSnapshot.clubs`; null = bez klubu (000 / „-“ / neregistrovaný). */
  club: number | null;
  /** DNF – vzdal (#538): označeno v Ručních časech; mimo pořadí, ne „na trati“. */
  dnf?: boolean;
};

export type OnlineCategory = SpeakerCategory & {
  /** Část URL `/vysledky/online/<slug>`. */
  slug: string;
  /** Krátký název na chip na mobilu (M 40, Ž 50, Dorci…). */
  short: string;
};

/**
 * Odpověď veřejného `/api/live/results` – jen data pro zobrazení, bez „teď“. Testovací běh
 * (#186) v ní není vůbec (Q117), proto ani žádný příznak testu.
 */
export type OnlineSnapshot = {
  year: number;
  /** Platná lhůta DNS v sekundách (podle toho, zda ročník / test má záznam startu). */
  dnsGraceS: number;
  categories: OnlineCategory[];
  runners: OnlineRunner[];
  /** Kdo dnes drží / vyrovnal traťový rekord (jen cíl, viz `records-live-core.ts`). */
  tr: TrMark[];
  /** Číselník klubů startovky (podle id, Q178); závodník na něj odkazuje indexem. */
  clubs: OnlineClub[];
  /** Okno veřejných živých výsledků (#337); chybí = otevřeno (starší snímek). */
  window?: LiveWindowState;
  /** Po zveřejnění oficiálních výsledků: kam přesměrovat (bez locale). */
  officialUrl?: string;
  /** Popisky veřejných mezičasů M1–M3 (#316); chybí = výchozí dva (1,3 km, 2,7 km). */
  pts?: string[];
  /** Pozice veřejných mezičasů ve stovkách metrů (null = neuvedena), souběžně s `pts`. */
  pp?: (number | null)[];
  /** Čísla označená DNF (#538); chybí = žádné. Na drátě se z nich nastaví `runner.dnf`. */
  dnf?: number[];
};

/**
 * Veřejný snímek podle okna živých výsledků (#337): mimo okno žádné časy ani traťové rekordy
 * (startovka zůstává kvůli tabuli v cíli), po zveřejnění navíc cíl přesměrování.
 */
export function gateOnline(snapshot: OnlineSnapshot, state: LiveWindowState): OnlineSnapshot {
  if (state === "open") return { ...snapshot, window: "open" };
  return {
    ...snapshot,
    window: state,
    ...(state === "published" ? { officialUrl: officialResultsPath(snapshot.year) } : {}),
    tr: [],
    runners: snapshot.runners.map((runner) => ({
      ...runner,
      m1: null,
      m2: null,
      ...("m3" in runner ? { m3: null } : {}),
      fin: null,
      late: null,
      ...("vm1" in runner ? { vm1: null } : {}),
      ...("vm2" in runner ? { vm2: null } : {}),
      ...("vm3" in runner ? { vm3: null } : {}),
    })),
  };
}

/**
 * Kompaktní podoba snímku na drátě (`/api/live/results`): závodník jako n-tice
 * `[číslo, jméno, kategorie, plánovaný start (epoch s), M1, M2, cíl, start potvrzen 0/1,
 * pozdní start s | null, index klubu | null]` a číselník klubů `k: [id, název][]`. Proti objektům
 * zhruba poloviční payload; běžící časy si počítá klient z plánovaného startu a mezičasů.
 */
type OnlineWireBase = [
  number,
  string,
  string,
  number,
  number | null,
  number | null,
  number | null,
  0 | 1,
  number | null,
  number | null,
];
/** Virtuální mezičasy pro řazení [vm1, vm2] nebo [vm1, vm2, vm3]; jen u závodníka, který je má. */
type OnlineWireVirtual =
  [number | null, number | null] | [number | null, number | null, number | null];

/**
 * N-tice závodníka na drátě. Bez virtuálních mezičasů beze změny: 10 položek, nebo 11 s M3.
 * S virtuálními mezičasy se na konec přidá pole [vm1, vm2, (vm3)].
 */
export type OnlineWireRunner =
  | OnlineWireBase
  | [...OnlineWireBase, number | null]
  | [...OnlineWireBase, OnlineWireVirtual]
  | [...OnlineWireBase, number | null, OnlineWireVirtual];

export type OnlineWire = Omit<OnlineSnapshot, "runners" | "clubs"> & {
  r: OnlineWireRunner[];
  k: [string, string][];
};

export function encodeOnline({ runners, clubs, ...rest }: OnlineSnapshot): OnlineWire {
  return {
    ...rest,
    k: clubs.map((c) => [c.id, c.name]),
    r: runners.map((x): OnlineWireRunner => {
      const row: OnlineWireRunner = [
        x.bib,
        x.name,
        x.cat,
        x.start,
        x.m1,
        x.m2,
        x.fin,
        x.started ? 1 : 0,
        x.late,
        x.club,
      ];
      // M3 (#316) jen při třetím veřejném mezičasu – jinak drát beze změny
      if (x.m3 !== undefined) row.push(x.m3);
      if (x.vm1 != null || x.vm2 != null || x.vm3 != null) {
        const vm: OnlineWireVirtual =
          x.m3 !== undefined
            ? [x.vm1 ?? null, x.vm2 ?? null, x.vm3 ?? null]
            : [x.vm1 ?? null, x.vm2 ?? null];
        (row as unknown as unknown[]).push(vm);
      }
      return row;
    }),
  };
}

export function decodeOnline({ r, k, ...rest }: OnlineWire): OnlineSnapshot {
  const dnf = new Set(rest.dnf ?? []);
  return {
    ...rest,
    clubs: (k ?? []).map(([id, name]) => ({ id, name, slug: clubIdSlug(id, name) })),
    runners: r.map((tuple) => {
      const [bib, name, cat, start, m1, m2, fin, started, late, club] = tuple;
      const tail = tuple.slice(10) as (number | null | OnlineWireVirtual)[];
      const last = tail[tail.length - 1];
      const vm = Array.isArray(last) ? last : undefined;
      const head = vm ? tail.slice(0, -1) : tail;
      const m3 = head.length > 0 ? (head[0] as number | null) : undefined;
      return {
        bib,
        name,
        cat,
        start,
        m1,
        m2,
        ...(m3 !== undefined ? { m3 } : {}),
        ...(vm ? { vm1: vm[0] ?? null, vm2: vm[1] ?? null } : {}),
        ...(vm && vm.length > 2 ? { vm3: vm[2] ?? null } : {}),
        fin,
        started: started === 1,
        late,
        club: club ?? null,
        ...(dnf.has(bib) ? { dnf: true } : {}),
      };
    }),
  };
}

/** Q113: s aspoň jedním záznamem startu platí kratší lhůta, jinak záložní (výchozí 30 min). */
export function effectiveDnsGrace(
  hasStartRecords: boolean,
  graceS: number,
  fallbackS: number,
): number {
  return hasStartRecords ? graceS : fallbackS;
}

/** Odchylka startu (+ = později) → štítek „pozdní start“, jen nad prahem (#228). */
export function lateStart(offsetS: number | null | undefined, limitS: number): number | null {
  return offsetS != null && offsetS > limitS ? offsetS : null;
}

/** Odstartoval = má záznam Startu nebo jakýkoli mezičas (mezičas bez Startu = Start ho přehlédl). */
export function hasStarted(r: OnlineRunner): boolean {
  return r.started || hasRecord(r);
}

/**
 * DNS: bez záznamu startu i mezičasu déle než lhůta po plánovaném startu. Stav se počítá
 * pokaždé znovu, takže když záznam přijde později (pozdní start), běžec se vrátí mezi běžce.
 */
export function isDns(r: OnlineRunner, now: number, graceS: number): boolean {
  return !hasStarted(r) && now > r.start + graceS;
}

const byStart = (a: OnlineRunner, b: OnlineRunner) => a.start - b.start || a.bib - b.bib;

export type OnlineCategoryState = {
  /** ① společný seznam (cíl + na trati) – stejné řádky jako speaker, jen celá kategorie. */
  rows: (ShownRow & { runner: OnlineRunner })[];
  /** ① na konci: odstartovali (záznam Startu), zatím bez mezičasu – podle startu. */
  running: OnlineRunner[];
  /** ② čekají na start – podle startovního času. */
  waiting: OnlineRunner[];
  /** ③ nestartovali (DNS) – podle startovního času. */
  dns: OnlineRunner[];
  /** ④ vzdali (DNF, #538) – podle čísla; bez pořadí, mimo „na trati“. */
  dnf: OnlineRunner[];
  total: number;
  finished: number;
  /** Na trati: se záznamem bez cíle + odstartovaní bez mezičasu. */
  onCourse: number;
  /** Nejlepší cílový čas (pro ztrátu), nebo null. */
  best: number | null;
  /** Cílové časy doběhlých vzestupně (virtuální pořadí). */
  finTimes: number[];
  /** Kategorie je konečná: všichni doběhlí mají ✓ a nikdo není na trati ani nečeká. */
  done: boolean;
  /** Průchod v poslední minutě (tečka na záložce). */
  recent: boolean;
  /** Nejdřívější a nejpozdější plánovaný start kategorie. */
  firstStart: number | null;
  lastStart: number | null;
};

export function onlineCategoryState(
  runners: readonly OnlineRunner[],
  now: number,
  graceS: number,
): OnlineCategoryState {
  const dnf = runners.filter((r) => r.dnf).sort((a, b) => a.bib - b.bib);
  const active = dnf.length > 0 ? runners.filter((r) => !r.dnf) : runners;
  // celý společný seznam ze speakeru (bez omezení na top 10)
  const base = categoryState(active, now, Number.POSITIVE_INFINITY);
  const rows = base.shown as OnlineCategoryState["rows"];
  const noRecord = active.filter((r) => !hasRecord(r)).sort(byStart);
  const running = noRecord.filter((r) => r.started);
  const waiting: OnlineRunner[] = [];
  const dns: OnlineRunner[] = [];
  for (const r of noRecord) {
    if (r.started) continue;
    (isDns(r, now, graceS) ? dns : waiting).push(r);
  }
  const onCourse = base.onCourse + running.length;
  const starts = runners.map((r) => r.start);
  return {
    rows,
    running,
    waiting,
    dns,
    dnf,
    total: runners.length,
    finished: base.finished,
    onCourse,
    best: base.finTimes[0] ?? null,
    finTimes: base.finTimes,
    done:
      base.finished > 0 &&
      rows.every((row) => row.runner.fin == null || row.final) &&
      onCourse === 0 &&
      waiting.length === 0,
    recent: rows.some((row) => row.recent),
    firstStart: starts.length ? Math.min(...starts) : null,
    lastStart: starts.length ? Math.max(...starts) : null,
  };
}

/** Ztráta na vítěze v sekundách (vítěz a nedoběhlí → null). */
export function lossOf(fin: number | null, best: number | null): number | null {
  if (fin == null || best == null || fin === best) return null;
  return fin - best;
}

/** Krátký stav běžce do výsledků hledání. */
export type SearchStatus =
  | { kind: "finished"; time: number; rank: number }
  | { kind: "on-course"; point: PointKey; time: number }
  | { kind: "running"; live: number }
  | { kind: "waiting"; start: number }
  | { kind: "dns" }
  | { kind: "dnf" };

export function searchStatus(
  r: OnlineRunner,
  catRunners: readonly OnlineRunner[],
  now: number,
  graceS: number,
): SearchStatus {
  if (r.dnf) return { kind: "dnf" };
  if (r.fin != null) {
    const finTimes = catRunners.filter((x) => x.fin != null && !x.dnf).map((x) => x.fin as number);
    return { kind: "finished", time: r.fin, rank: virtualRank(finTimes, r.fin) };
  }
  const k = lastPoint(r);
  if (k) return { kind: "on-course", point: k, time: r[k] as number };
  if (r.started) return { kind: "running", live: now - r.start };
  if (isDns(r, now, graceS)) return { kind: "dns" };
  return { kind: "waiting", start: r.start };
}

/* ---------- kategorie: URL a krátký název ---------- */

/** `muži nad 40 let` → `muzi-nad-40-let`. */
export function slugify(value: string): string {
  return normalizeSearch(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Slug pro každou kategorii; prázdný nebo duplicitní slug dostane id kategorie. */
export function categorySlugs(categories: readonly { id: string; name: string }[]): string[] {
  const seen = new Set<string>();
  return categories.map((c) => {
    let slug = slugify(c.name) || slugify(c.id) || "k";
    if (seen.has(slug)) slug = `${slug}-${slugify(c.id) || seen.size}`;
    seen.add(slug);
    return slug;
  });
}

/** Krátký název na chip: „muži nad 40 let“ → „M 40“, „dorostenci“ → „Dorci“, jinak název. */
export function categoryShort(name: string): string {
  const trimmed = name.trim();
  const over = /^(muži|ženy)\s+nad\s+(\d+)/i.exec(trimmed);
  if (over) return `${over[1].toLowerCase() === "muži" ? "M" : "Ž"} ${over[2]}`;
  const n = trimmed.toLowerCase();
  if (n === "dorostenci") return "Dorci";
  if (n === "dorostenky") return "Dorky";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** Kategorie podle slugu z URL (bez rozlišení velikosti písmen), jinak null. */
export function findCategoryBySlug<T extends { slug: string }>(
  categories: readonly T[],
  slug: string | null | undefined,
): T | null {
  if (!slug) return null;
  const s = slug.toLowerCase();
  return categories.find((c) => c.slug === s) ?? null;
}

/**
 * Číselník klubů podle id (Q178: dva kódy = dva kluby, dokud je admin nesloučí). Název je ze
 * startovky ročníku; „bez klubu“ (000 / „-“ / neregistrovaný) do číselníku nepatří.
 */
export function clubDictionary(
  entries: readonly ({ id: string; name: string | null } | undefined)[],
): {
  clubs: OnlineClub[];
  indexOf: (e: { id: string; name: string | null } | undefined) => number | null;
} {
  const clubs: OnlineClub[] = [];
  const index = new Map<string, number>();
  for (const e of entries) {
    if (!e || isNoClub(e.name)) continue;
    const id = clubKey(e.id);
    if (!id || index.has(id)) continue;
    const name = (e.name ?? "").trim();
    index.set(id, clubs.length);
    clubs.push({ id, name, slug: clubIdSlug(id, name) });
  }
  return {
    clubs,
    indexOf: (e) => (e && !isNoClub(e.name) ? (index.get(clubKey(e.id)) ?? null) : null),
  };
}

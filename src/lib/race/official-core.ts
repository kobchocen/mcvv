/**
 * Oficiální výsledky ročníku (#337, #252): náhled z cílových časů (`mcvv_split`, split 9),
 * kontrola hlavním rozhodčím, zveřejnění do `mcvv_time` a časové okno veřejných živých
 * výsledků. Čisté funkce bez DB a frameworku.
 */
import { FINISH_MAX_SECONDS, FINISH_MIN_SECONDS } from "@/lib/live/finish-core";

/** Stav zveřejnění oficiálních výsledků ročníku (`mcvv_setting`, JSON). */
export const officialPublishedKey = (year: number) => `results.official.${year}`;
/** Kontrola hlavním rozhodčím (`mcvv_setting`, JSON): váže se na otisk náhledu. */
export const officialCheckKey = (year: number) => `results.check.${year}`;
/** Ruční přebití okna živých výsledků (`mcvv_setting`, JSON `{year, mode}`). */
export const LIVE_WINDOW_KEY = "live.window";

export type OfficialStamp = {
  at: string;
  by: string;
  hash: string;
  count: number;
  /** Běh testovacího režimu (stínový ročník): razítko platí jen pro tento běh. */
  run?: number;
  /** Počet DNF ve zveřejněných / zkontrolovaných výsledcích (#538). */
  dnf?: number;
  /** Znovuzveřejnění (MD-153): kolikrát, kdy poprvé zveřejněno a důvod posledního. */
  republished?: number;
  firstAt?: string;
  reason?: string;
};

export function parseStamp(raw: string | null | undefined): OfficialStamp | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<OfficialStamp>;
    if (
      typeof value.at !== "string" ||
      typeof value.by !== "string" ||
      typeof value.hash !== "string" ||
      typeof value.count !== "number"
    ) {
      return null;
    }
    const stamp: OfficialStamp = {
      at: value.at,
      by: value.by,
      hash: value.hash,
      count: value.count,
    };
    if (typeof value.run === "number") stamp.run = value.run;
    if (typeof value.dnf === "number") stamp.dnf = value.dnf;
    if (typeof value.republished === "number") stamp.republished = value.republished;
    if (typeof value.firstAt === "string") stamp.firstAt = value.firstAt;
    if (typeof value.reason === "string") stamp.reason = value.reason;
    return stamp;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Okno veřejných živých výsledků

export type LiveWindowMode = "auto" | "open" | "closed";
export type LiveWindowState = "before" | "open" | "closed" | "published";

export function parseLiveWindow(raw: string | null | undefined, year: number): LiveWindowMode {
  if (!raw) return "auto";
  try {
    const value = JSON.parse(raw) as { year?: unknown; mode?: unknown };
    if (value.year !== year) return "auto";
    return value.mode === "open" || value.mode === "closed" ? value.mode : "auto";
  } catch {
    return "auto";
  }
}

/**
 * Stav okna: po zveřejnění oficiálních výsledků vždy zavřeno (přesměrování), jinak ruční
 * přebití admina, jinak automaticky od nuly ročníku.
 */
export function liveWindowState(input: {
  now: Date;
  raceStart: Date;
  mode: LiveWindowMode;
  published: boolean;
}): LiveWindowState {
  if (input.published) return "published";
  if (input.mode === "closed") return "closed";
  if (input.mode === "open") return "open";
  return input.now.getTime() >= input.raceStart.getTime() ? "open" : "before";
}

/** Oficiální výsledky ročníku (cíl přesměrování po zveřejnění). */
/**
 * Razítko (kontrola / zveřejnění) stínového ročníku platí jen pro běžící test, ve kterém
 * vzniklo – starší běh se nepočítá. Ostrý ročník (`runId` null) bere razítko jak je.
 */
export function stampForRun(
  stamp: OfficialStamp | null,
  runId: number | null,
): OfficialStamp | null {
  if (runId == null) return stamp;
  return stamp && stamp.run === runId ? stamp : null;
}

/**
 * Smí se ukázat oficiální výsledky ročníku (`/results/<rok>`)? Ostrý ročník jen s řádky
 * v `mcvv_time` (ty vzniknou až zveřejněním po kontrole hlavním rozhodčím), test (`?test=1`)
 * jen po zveřejnění v tomtéž běhu testu – stejná brána jako ostře, nic se neobchází.
 */
export function officialResultsVisible(
  input:
    | { test: false; existingResults: number }
    | { test: true; published: OfficialStamp | null; runId: number | null },
): boolean {
  if (!input.test) return input.existingResults > 0;
  return input.runId != null && stampForRun(input.published, input.runId) !== null;
}

export function officialResultsPath(year: number): `/results/${number}` {
  return `/results/${year}`;
}

// ---------------------------------------------------------------------------
// Náhled a zveřejnění

export type OfficialRosterRow = {
  bib: number;
  runnerId: string;
  runnerName: string;
  clubId: string;
  clubName: string;
  categoryId: string;
};

export type OfficialRow = OfficialRosterRow & { time: number };

export type OfficialIssue =
  | { kind: "too-fast" | "too-long"; bib: number; time: number }
  | { kind: "not-on-roster"; bib: number; time: number }
  | { kind: "started-no-finish"; bib: number }
  /** Označen DNF, ale má cílový čas: ve výsledcích je DNF, dokud se označení nezruší. */
  | { kind: "dnf-with-finish"; bib: number; time: number }
  /** Označení DNF čísla, které není ve startovce (do výsledků nejde nic). */
  | { kind: "dnf-not-on-roster"; bib: number };

export type OfficialPreview = {
  rows: OfficialRow[];
  /** DNF (#538): běžci startovky označení „vzdal“ – bez času a pořadí, mimo statistiky. */
  dnf: OfficialRosterRow[];
  issues: OfficialIssue[];
  rosterCount: number;
  noFinish: number;
  hash: string;
};

/**
 * Náhled oficiálních výsledků: každý běžec startovky s cílovým časem (čistý čas od startu
 * ze startovky, pozdní starty se neopravují). Podezřelé časy a cíl bez běžce ve startovce
 * jsou upozornění pro rozhodčího; do výsledků jde jen čas běžce ze startovky.
 */
export function buildOfficialPreview(
  roster: readonly OfficialRosterRow[],
  finish: ReadonlyMap<number, number>,
  started: ReadonlySet<number> = new Set(),
  dnfBibs: ReadonlySet<number> = new Set(),
): OfficialPreview {
  const rows: OfficialRow[] = [];
  const dnf: OfficialRosterRow[] = [];
  const issues: OfficialIssue[] = [];
  const onRoster = new Set<number>();
  for (const runner of roster) {
    onRoster.add(runner.bib);
    const time = finish.get(runner.bib);
    if (dnfBibs.has(runner.bib)) {
      // DNF je výslovné rozhodnutí (Ruční časy); cílový čas jen upozorní rozhodčího.
      if (time !== undefined) issues.push({ kind: "dnf-with-finish", bib: runner.bib, time });
      dnf.push(runner);
      continue;
    }
    if (time === undefined) {
      if (started.has(runner.bib)) issues.push({ kind: "started-no-finish", bib: runner.bib });
      continue;
    }
    if (time < FINISH_MIN_SECONDS) issues.push({ kind: "too-fast", bib: runner.bib, time });
    else if (time > FINISH_MAX_SECONDS) issues.push({ kind: "too-long", bib: runner.bib, time });
    rows.push({ ...runner, time });
  }
  for (const [bib, time] of [...finish].sort((a, b) => a[0] - b[0])) {
    if (!onRoster.has(bib) && !dnfBibs.has(bib)) issues.push({ kind: "not-on-roster", bib, time });
  }
  for (const bib of [...dnfBibs].sort((a, b) => a - b)) {
    if (!onRoster.has(bib)) issues.push({ kind: "dnf-not-on-roster", bib });
  }
  rows.sort((a, b) => a.time - b.time || a.bib - b.bib);
  dnf.sort((a, b) => a.bib - b.bib);
  return {
    rows,
    dnf,
    issues,
    rosterCount: roster.length,
    noFinish: roster.length - rows.length - dnf.length,
    hash: previewHash(rows, dnf),
  };
}

/**
 * Otisk náhledu (FNV-1a 32 bit přes čísla, běžce, kategorie a časy; DNF zvlášť). Bez DNF je
 * stejný jako dřív, takže starší razítka kontroly platí dál.
 */
export function previewHash(
  rows: readonly OfficialRow[],
  dnf: readonly OfficialRosterRow[] = [],
): string {
  let text = [...rows]
    .sort((a, b) => a.bib - b.bib)
    .map((r) => `${r.bib}:${r.runnerId}:${r.categoryId}:${r.clubId}:${r.time}`)
    .join("|");
  if (dnf.length > 0) {
    text += `#dnf|${[...dnf]
      .sort((a, b) => a.bib - b.bib)
      .map((r) => `${r.bib}:${r.runnerId}:${r.categoryId}:${r.clubId}`)
      .join("|")}`;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const count = dnf.length > 0 ? `${rows.length}d${dnf.length}` : `${rows.length}`;
  return `${count}-${hash.toString(16).padStart(8, "0")}`;
}

export type PublishBlock =
  "published" | "has_results" | "empty" | "no_check" | "stale_check" | "test_running";

/** Smí se zveřejnit? Jen po kontrole rozhodčím nad stejnými daty, jednou za ročník. */
export function publishBlock(input: {
  preview: Pick<OfficialPreview, "rows" | "hash">;
  check: OfficialStamp | null;
  published: OfficialStamp | null;
  existingResults: number;
  testRunning: boolean;
}): PublishBlock | null {
  if (input.published) return "published";
  if (input.existingResults > 0) return "has_results";
  if (input.testRunning) return "test_running";
  if (input.preview.rows.length === 0) return "empty";
  if (!input.check) return "no_check";
  if (input.check.hash !== input.preview.hash) return "stale_check";
  return null;
}

// ---------------------------------------------------------------------------
// Znovuzveřejnění (MD-153)

/** Stav běžce v oficiálních výsledcích: čas, nebo DNF. */
export type OfficialEntry = {
  runnerId: string;
  runnerName: string;
  clubId: string;
  clubName: string;
  categoryId: string;
  /** null = DNF */
  time: number | null;
};

export type OfficialChange = {
  runnerId: string;
  runnerName: string;
  before: OfficialEntry | null;
  after: OfficialEntry | null;
};

export type OfficialDiff = {
  added: OfficialChange[];
  removed: OfficialChange[];
  changed: OfficialChange[];
};

/** Zveřejněné výsledky (`mcvv_time` + `mcvv_time_dnf`) jako seznam stavů běžců. */
export function publishedEntries(
  results: readonly (Omit<OfficialEntry, "time"> & { time: number })[],
  dnf: readonly Omit<OfficialEntry, "time">[],
): OfficialEntry[] {
  return [
    ...results.map((row) => ({ ...row, time: row.time })),
    ...dnf.map((row) => ({ ...row, time: null })),
  ];
}

/** Náhled jako seznam stavů běžců (stejný tvar jako `publishedEntries`). */
export function previewEntries(preview: Pick<OfficialPreview, "rows" | "dnf">): OfficialEntry[] {
  const pick = (row: OfficialRosterRow, time: number | null): OfficialEntry => ({
    runnerId: row.runnerId,
    runnerName: row.runnerName,
    clubId: row.clubId,
    clubName: row.clubName,
    categoryId: row.categoryId,
    time,
  });
  return [
    ...preview.rows.map((row) => pick(row, row.time)),
    ...preview.dnf.map((row) => pick(row, null)),
  ];
}

const sameEntry = (a: OfficialEntry, b: OfficialEntry) =>
  a.time === b.time && a.categoryId === b.categoryId && a.clubId === b.clubId;

/**
 * Rozdíl zveřejněných výsledků a nového náhledu podle běžce: přidaní, odebraní a změnění
 * (čas, DNF, kategorie, klub). Jména se neporovnávají – při znovuzveřejnění zůstávají.
 */
export function diffOfficial(
  before: readonly OfficialEntry[],
  after: readonly OfficialEntry[],
): OfficialDiff {
  const old = new Map(before.map((row) => [row.runnerId, row]));
  const next = new Map(after.map((row) => [row.runnerId, row]));
  const diff: OfficialDiff = { added: [], removed: [], changed: [] };
  for (const row of after) {
    const prev = old.get(row.runnerId);
    if (!prev)
      diff.added.push({
        runnerId: row.runnerId,
        runnerName: row.runnerName,
        before: null,
        after: row,
      });
    else if (!sameEntry(prev, row)) {
      diff.changed.push({
        runnerId: row.runnerId,
        runnerName: prev.runnerName,
        before: prev,
        after: row,
      });
    }
  }
  for (const row of before) {
    if (!next.has(row.runnerId)) {
      diff.removed.push({
        runnerId: row.runnerId,
        runnerName: row.runnerName,
        before: row,
        after: null,
      });
    }
  }
  const byName = (a: OfficialChange, b: OfficialChange) =>
    a.runnerName.localeCompare(b.runnerName, "cs") || a.runnerId.localeCompare(b.runnerId);
  diff.added.sort(byName);
  diff.removed.sort(byName);
  diff.changed.sort(byName);
  return diff;
}

export const diffSize = (diff: OfficialDiff) =>
  diff.added.length + diff.removed.length + diff.changed.length;

export type RepublishBlock =
  "not_published" | "legacy" | "test_running" | "empty" | "no_check" | "stale_check" | "unchanged";

/**
 * Smí se ročník znovu zveřejnit? Jen ročník zveřejněný tímto systémem (razítko, od roku
 * `rosterSince`), mimo test, s novou kontrolou rozhodčího nad aktuálním náhledem (po posledním
 * zveřejnění) a jen když se výsledky opravdu mění.
 */
export function republishBlock(input: {
  year: number;
  rosterSince: number;
  preview: Pick<OfficialPreview, "rows" | "hash">;
  check: OfficialStamp | null;
  published: OfficialStamp | null;
  testRunning: boolean;
  diff: OfficialDiff;
}): RepublishBlock | null {
  if (input.year < input.rosterSince) return "legacy";
  if (!input.published) return "not_published";
  if (input.testRunning) return "test_running";
  if (input.preview.rows.length === 0) return "empty";
  if (diffSize(input.diff) === 0) return "unchanged";
  if (!input.check || input.check.at < input.published.at) return "no_check";
  if (input.check.hash !== input.preview.hash) return "stale_check";
  return null;
}

/** Silné potvrzení znovuzveřejnění: opsaný ročník a důvod (aspoň 5 znaků). */
export function republishConfirmation(
  year: number,
  typedYear: string,
  reason: string,
): { ok: true; reason: string } | { ok: false; error: "confirm" | "reason" } {
  if (typedYear.trim() !== String(year)) return { ok: false, error: "confirm" };
  const clean = reason.replace(/\s+/g, " ").trim().slice(0, 500);
  if (clean.length < 5) return { ok: false, error: "reason" };
  return { ok: true, reason: clean };
}

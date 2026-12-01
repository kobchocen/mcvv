/**
 * Varování u zápisu mezičasu po plánovaném startu: číslo přijmeme, ale obsluhu upozorníme.
 * Před startem zůstává odmítnutí beze změny (řeší `checkPunch`).
 */
import { FINISH_SPLIT } from "./stations";

export const SPLIT_WARNINGS = ["unknown-bib", "already-finished", "not-started"] as const;
export type SplitWarning = (typeof SPLIT_WARNINGS)[number];

export type FieldBibs = {
  roster: number[];
  started: number[];
  finished: number[];
};

export const EMPTY_FIELD_BIBS: FieldBibs = { roster: [], started: [], finished: [] };

export type SplitWarningField = {
  roster: ReadonlySet<number>;
  started: ReadonlySet<number>;
  finished: ReadonlySet<number>;
};

export const EMPTY_SPLIT_WARNING_FIELD: SplitWarningField = {
  roster: new Set(),
  started: new Set(),
  finished: new Set(),
};

/** Pořadí určuje, který štítek má přednost, když platí víc důvodů. */
export function classifySplitWarning(
  bib: number,
  station: string,
  field: SplitWarningField,
): SplitWarning | null {
  if (!field.roster.has(bib)) return "unknown-bib";
  if (station !== FINISH_SPLIT && field.finished.has(bib)) return "already-finished";
  if (!field.started.has(bib)) return "not-started";
  return null;
}

/** Vybere hlavní varování z poznámky deníku (`unknown-bib;existing=12`). */
export function primarySplitWarning(note?: string | null): SplitWarning | null {
  if (!note) return null;
  const tokens = new Set(note.split(";"));
  for (const warning of SPLIT_WARNINGS) {
    if (tokens.has(warning)) return warning;
  }
  return null;
}

export function splitWarningStateKey(
  warning: SplitWarning,
): "unknownBib" | "alreadyFinished" | "notStarted" {
  switch (warning) {
    case "unknown-bib":
      return "unknownBib";
    case "already-finished":
      return "alreadyFinished";
    case "not-started":
      return "notStarted";
  }
}

/** Stavy, ve kterých řádek nese svůj vlastní štítek a žádné varování ze startovky. */
const NO_WARNING_STATES = new Set(["deleted", "duplicate", "draft", "rejected", "error"]);

/**
 * Varování u řádku zápisu na stanici. Smazaný zápis žádné varování nemá – jinak by zůstal
 * štítek „neodstartoval?“ z poznámky deníku, i když je zápis smazaný (a tlačítko už nejde).
 * Stejně tak duplicita: její štítek je vždy „duplicita“. Poznámka deníku u ní nese i varování
 * (`unknown-bib;existing=12`), které by jinak štítek „duplicita“ přebilo „neznámým číslem“.
 * Po potvrzení serveru platí jen poznámka z deníku (auto-start by jinak varování shodil).
 */
export function recordSplitWarning(
  record: {
    bib: number | null;
    split: string;
    state: string;
    note?: string | null;
    dupHint?: boolean;
  },
  field: SplitWarningField,
): SplitWarning | null {
  if (NO_WARNING_STATES.has(record.state)) return null;
  // Čeká na server, ale z fronty je už jasné, že číslo na stanovišti je → štítek „duplicita“.
  if (record.state === "pending" && record.dupHint) return null;
  const fromNote = primarySplitWarning(record.note);
  if (fromNote) return fromNote;
  if (record.bib === null || record.state !== "pending") return null;
  return classifySplitWarning(record.bib, record.split, field);
}

/** Startovka je načtená – jen pak se dá říct, že číslo „není ve startovce“. */
export function isRosterLoaded(field: SplitWarningField): boolean {
  return field.roster.size > 0;
}

/** Číslo, které při zadání není ve (načtené) startovce → ukládá se jako razítko `?`. */
export function isUnknownBib(bib: number, field: SplitWarningField): boolean {
  return isRosterLoaded(field) && !field.roster.has(bib);
}

/** Poznámka do deníku zápisu (`mcvv_split_entry.note`). */
export function webSplitNote(input: {
  knownBib: boolean;
  hadStart: boolean;
  alreadyFinished: boolean;
  station: string;
  existingTime?: number;
}): string | null {
  const warning = classifySplitWarning(1, input.station, {
    roster: new Set(input.knownBib ? [1] : []),
    started: new Set(input.hadStart ? [1] : []),
    finished: new Set(input.alreadyFinished ? [1] : []),
  });
  const notes = [
    warning,
    input.existingTime !== undefined ? `existing=${input.existingTime}` : null,
  ].filter(Boolean);
  return notes.length > 0 ? notes.join(";") : null;
}

export function fieldBibsFrom(input: {
  rosterBibs: readonly number[];
  startedBibs: ReadonlySet<number>;
  splits: readonly { bib: number; split: string }[];
}): FieldBibs {
  const finished = new Set<number>();
  for (const row of input.splits) {
    if (row.split === FINISH_SPLIT) finished.add(row.bib);
  }
  return {
    roster: [...input.rosterBibs],
    started: [...input.startedBibs],
    finished: [...finished],
  };
}

export function warningFieldFromBibs(bibs: FieldBibs): SplitWarningField {
  return {
    roster: new Set(bibs.roster),
    started: new Set(bibs.started),
    finished: new Set(bibs.finished),
  };
}

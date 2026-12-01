import { z } from "zod";

import { isSplitCode, LEGACY_START_STATION } from "./stations";

/**
 * Čistá logika příjmu mezičasů (bez DB): validace dávek, výpočet času a rozhodnutí,
 * co se stane s řádkem `mcvv_split` (klíč `(cislo, rok, split)` jako legacy PK).
 */

export const MAX_BATCH = 200;
export const MAX_BIB = 999;
/** `mcvv_split.time` je smallint; reálně nikdo neběží déle než 6 h. */
export const MAX_RACE_SECONDS = 6 * 3600;
/** Tolerance hodin zařízení dopředu proti serveru. */
export const FUTURE_SKEW_MS = 2 * 60_000;
/** Zápis starší než tohle (offline fronta) už nepřijímáme. */
export const MAX_AGE_MS = 24 * 3600_000;

const entryId = z
  .string()
  .regex(/^[A-Za-z0-9-]{8,64}$/, "invalid id")
  .describe("UUID zápisu ze zařízení");

const bib = z.number().int().min(1).max(MAX_BIB);
/**
 * Webový klient: split 1–9 / a–z. Starý kód "0" (stanoviště Start, #203) projde validací jen
 * proto, aby zápis z fronty zařízení nezablokoval celou dávku; server ho odmítne bez zápisu
 * (start zapisuje jen obrazovka Start, MD-49 bod 26).
 */
const webStation = z
  .string()
  .refine((code) => isSplitCode(code) || code === LEGACY_START_STATION, "invalid station");

/** Zápis ze zrušeného stanoviště Start (fronta starého klienta). */
export function isLegacyStartEntry(entry: { split: string }): boolean {
  return entry.split === LEGACY_START_STATION;
}

/** Poznámka u odmítnutého zápisu ze zrušeného stanoviště Start. */
export const START_MOVED_NOTE = "start-moved";

export const webEntrySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    id: entryId,
    split: webStation,
    bib,
    punchedAt: z.number().int().positive(),
    /** Doplnění čísla k razítku, které už je na serveru jako díra (MD-62) – díru uzavře. */
    stamp: entryId.optional(),
  }),
  z.object({
    action: z.literal("correct"),
    id: entryId,
    replaces: entryId,
    split: webStation,
    bib,
    punchedAt: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("delete"),
    id: entryId,
    replaces: entryId,
    split: webStation,
  }),
  /** Razítko bez čísla (MD-62): na serveru díra, kterou šéf trati přiřadí v Přehledu trati. */
  z.object({
    action: z.literal("stamp"),
    id: entryId,
    split: webStation,
    punchedAt: z.number().int().positive(),
    /** Číslo, které obsluha zadala (neznámé číslo / přehozeno na razítko) – jen informace k díře. */
    entered: bib.optional(),
  }),
  /** Duplicita (MD-70): ✗ uvolní nový zápis na díru, původní zůstane. */
  z.object({
    action: z.literal("dup-drop"),
    id: entryId,
    replaces: entryId,
    split: webStation,
  }),
  /** Duplicita (MD-70): ✓ potvrdí nový zápis, původní uvolní na díru. */
  z.object({
    action: z.literal("dup-take"),
    id: entryId,
    replaces: entryId,
    split: webStation,
  }),
]);

export const webBatchSchema = z.object({
  entries: z.array(webEntrySchema).min(1).max(MAX_BATCH),
});

export type WebEntry = z.infer<typeof webEntrySchema>;

export function isDuplicateEntry(
  entry: WebEntry,
): entry is Extract<WebEntry, { action: "dup-drop" | "dup-take" }> {
  return entry.action === "dup-drop" || entry.action === "dup-take";
}

export type Outcome =
  | "applied"
  | "duplicate"
  | "unchanged"
  | "conflict"
  | "resolved"
  | "rejected"
  | "replaced"
  | "deleted"
  // Razítko bez čísla (MD-62): otevřená díra / číslo doplnila obsluha / přiřadil šéf trati.
  | "hole"
  | "filled"
  | "assigned";

/** Stavy, ve kterých zápis „vlastní“ řádek v mcvv_split. */
export const OWNING_OUTCOMES: Outcome[] = ["applied", "resolved"];

export type WriteDecision = "insert" | "duplicate" | "unchanged" | "conflict";

/**
 * - nic tam není → zapsat;
 * - web (splitmaker): první zápis vyhrává, další je duplicita (dvojí zadání téhož běžce);
 * - OBD (historické zápisy): stejná hodnota = beze změny, jiná = konflikt.
 */
export function decideWrite(
  existing: { time: number } | null,
  incomingTime: number,
  source: "web" | "obd",
): WriteDecision {
  if (!existing) return "insert";
  if (source === "web") return "duplicate";
  return existing.time === incomingTime ? "unchanged" : "conflict";
}

export type TimeCheck = { ok: true; time: number } | { ok: false; reason: string };

/** Poznámka u díry s kontextem „obsluha zadala číslo …“ (`entered=88`). */
export function enteredNote(entered: number | undefined): string | null {
  return entered === undefined ? null : `entered=${entered}`;
}

/** Zadané číslo z poznámky díry (`entered=88`), jinak null. */
export function parseEnteredNote(note: string | null | undefined): number | null {
  const match = /(?:^|;)entered=(\d{1,3})(?:;|$)/.exec(note ?? "");
  return match ? Number(match[1]) : null;
}

/** Okamžik razítka bez čísla: jen kontrola hodin (start čísla ještě neznáme). */
export function checkStampAt(punchedAt: number, now: Date): string | null {
  if (punchedAt > now.getTime() + FUTURE_SKEW_MS) return "future";
  if (punchedAt < now.getTime() - MAX_AGE_MS) return "stale";
  return null;
}

/** Čas od startu z okamžiku průběhu; odmítne nesmysly (před startem, zastaralé, z budoucnosti). */
export function checkPunch(punchedAt: number, startAt: Date, now: Date): TimeCheck {
  if (punchedAt > now.getTime() + FUTURE_SKEW_MS) {
    return { ok: false, reason: "future" };
  }
  if (punchedAt < now.getTime() - MAX_AGE_MS) {
    return { ok: false, reason: "stale" };
  }
  const time = Math.floor((punchedAt - startAt.getTime()) / 1000);
  if (time < 0) return { ok: false, reason: "before-start" };
  if (time > MAX_RACE_SECONDS) return { ok: false, reason: "too-long" };
  return { ok: true, time };
}

/** Odpověď pro klienta: souhrn počtů podle výsledku. */
export function summarize(outcomes: Outcome[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const outcome of outcomes) counts[outcome] = (counts[outcome] ?? 0) + 1;
  return counts;
}

/** Ochrana proti CSRF u cookie session: Origin musí sedět s hostem požadavku. */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

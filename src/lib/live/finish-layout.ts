/**
 * Stanice v cíli na PC (Pavel 29. 11.): primárně se obsluhují z notebooku/PC fyzickou
 * klávesnicí, mobil je záloha. Rozložení se přepíná stejně jako u Mezičasů
 * (`DESKTOP_SPLITS_QUERY`: ≥ 1200 px a myš/trackpad). Čistá logika klávesnice Čísel.
 */
import { applyBibKey } from "./splits-input";

/**
 * PC rozložení cílových stanic: jemný pointer a šířka od 1024 px (notebook 1366 px se
 * 125% zvětšením má jen ~1093 px, proto ne 1200 px jako Mezičasy). Hrubý pointer
 * (mobil, tablet) = mobilní rozložení s klávesnicí na displeji a bez pole (žádná
 * systémová klávesnice).
 */
export const FINISH_DESKTOP_MIN_WIDTH_PX = 1024;
export const FINISH_DESKTOP_QUERY = `(min-width: ${FINISH_DESKTOP_MIN_WIDTH_PX}px) and (pointer: fine)`;

/** Id pole čísla na stanici Čísla (pole si klávesy zpracuje samo). */
export const FINISH_BIB_INPUT_ID = "finish-bib";

type KeyTarget = {
  id?: string;
  tagName?: string;
  isContentEditable?: boolean;
} | null;

export type FinishBibKeyEvent = {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: KeyTarget | EventTarget | null;
};

/** Klávesa pro prázdné / nečitelné číslo: plus na hlavní i numerické klávesnici. */
export function isFinishBlankBibKey(event: Pick<FinishBibKeyEvent, "key" | "code">): boolean {
  return event.key === "+";
}

export type FinishBibKeyAction = "ignore" | "submit" | "edit" | "blank";

/**
 * Co udělat s klávesou mimo pole čísla: číslice / Backspace / Delete / Esc upraví číslo,
 * Enter ho zapíše, plus přidá prázdné číslo. Pole čísla, jiná textová pole (včetně
 * in-line opravy ve frontě), zkratky s Ctrl/Cmd/Alt a Enter na tlačítku nebo odkazu
 * (nativní klik) se nechají být.
 */
export function finishBibKeyAction(event: FinishBibKeyEvent): FinishBibKeyAction {
  if (event.ctrlKey || event.metaKey || event.altKey) return "ignore";
  const el = (event.target ?? null) as KeyTarget;
  const tag = el && typeof el === "object" && el.tagName ? String(el.tagName).toUpperCase() : "";
  if (el && typeof el === "object" && el.id === FINISH_BIB_INPUT_ID) return "ignore";
  const editable = Boolean(el && typeof el === "object" && el.isContentEditable);
  if (editable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return "ignore";
  if (event.key === "Enter") return tag === "BUTTON" || tag === "A" ? "ignore" : "submit";
  if (isFinishBlankBibKey(event)) return "blank";
  if (/^\d$/.test(event.key)) return "edit";
  if (event.key === "Backspace" || event.key === "Delete" || event.key === "Escape") return "edit";
  return "ignore";
}

/** Úprava čísla klávesou (Delete = smazat vše jako Esc). */
export function sanitizeFinishBibInput(value: string, key: string): string {
  return applyBibKey(value, key === "Delete" ? "Escape" : key);
}

/**
 * QR na čísle má tvar MCVV{rok}-{číslo} (např. MCVV2026-173). Čtečka ho napíše
 * jako klávesnice; prefix i pomlčka se ignorují, výsledkem je jen startovní číslo.
 */
export function parseFinishBibQr(raw: string): string | null {
  const m = raw.trim().match(/MCVV\d{4}-(\d{1,3})\s*$/i);
  if (!m) return null;
  const bib = m[1].replace(/^0+/, "");
  return bib || null;
}

/** HID čtečka posílá znaky rychle za sebou; po pauze jde o ruční zápis. */
export const FINISH_SCAN_IDLE_MS = 500;

/** Přidá znak z čtečky nebo klávesnice do vyrovnávací paměti (plus je zkratka, ne část QR). */
export function appendFinishBibScan(buffer: string, key: string): string {
  if (key === "+" || key.length !== 1) return buffer;
  return buffer + key;
}

/** Text z pole čísla: jen číslice, nejvýš 3, bez úvodních nul. QR payload vezme číslo za pomlčkou. */
export function typedFinishBib(raw: string): string {
  return parseFinishBibQr(raw) ?? raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3);
}

/** Znaky kódu stanice (bez 0/O a 1/I, ať se na obrazovce nepletou). */
const STATION_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Náhodný 4znakový kód stanice (záložky) Stopek / Čísel. */
export function stationCode(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < 4; i += 1) {
    out +=
      STATION_ALPHABET[Math.floor(random() * STATION_ALPHABET.length) % STATION_ALPHABET.length];
  }
  return out;
}

const CLOCK = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Prague",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/**
 * hh:mm:ss (Europe/Prague) vždy se dvěma číslicemi hodin – hlavička stanice nesmí měnit
 * šířku podle času (dřív „9:05:03.“ ráno vs. „10:05:03“). `tenths` přidá desetiny.
 */
export function formatFinishClock(ms: number, tenths = false): string {
  const parts = CLOCK.formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const base = `${get("hour").padStart(2, "0")}:${get("minute")}:${get("second")}`;
  return tenths ? `${base}.${Math.floor((((ms % 1000) + 1000) % 1000) / 100)}` : base;
}

type FocusTarget = {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
} | null;

/** Oblast, ze které se fokus do pole čísla nevrací (menu záložního tisku apod.). */
export const FINISH_KEEP_FOCUS_ATTR = "data-finish-keep-focus";

/**
 * Má se fokus vrátit do pole čísla (PC, Čísla)? Ano, když fokus nikde není (body,
 * zavřené menu/dialog), nebo je na tlačítku/odkazu mimo chráněnou oblast. Ne, když je
 * v jiném textovém poli nebo v oblasti s `data-finish-keep-focus`.
 */
export function shouldRefocusBibInput(active: FocusTarget): boolean {
  if (!active || typeof active !== "object") return true;
  const tag = active.tagName ? String(active.tagName).toUpperCase() : "";
  if (tag === "BODY" || tag === "HTML" || tag === "") return true;
  if (active.isContentEditable) return false;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
  if (typeof active.closest === "function" && active.closest(`[${FINISH_KEEP_FOCUS_ATTR}]`)) {
    return false;
  }
  return true;
}

/** Jak dlouho platí první stisk Delete (smazání posledního čísla z klávesnice). */
export const DELETE_LAST_ARM_MS = 4000;

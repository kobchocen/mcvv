/**
 * Stanice v cíli na PC (Pavel 29. 11.): primárně se obsluhují z notebooku/PC fyzickou
 * klávesnicí, mobil je záloha. Rozložení se přepíná stejně jako u Mezičasů
 * (`DESKTOP_SPLITS_QUERY`: ≥ 1200 px a myš/trackpad). Čistá logika klávesnice Čísel.
 */
import { applyBibKey } from "./splits-input";

/** Id pole čísla na stanici Čísla (pole si klávesy zpracuje samo). */
export const FINISH_BIB_INPUT_ID = "finish-bib";

type KeyTarget = {
  id?: string;
  tagName?: string;
  isContentEditable?: boolean;
} | null;

export type FinishBibKeyEvent = {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: KeyTarget | EventTarget | null;
};

/**
 * Co udělat s klávesou mimo pole čísla: číslice / Backspace / Delete / Esc upraví číslo,
 * Enter ho zapíše. Pole čísla, jiná textová pole, zkratky s Ctrl/Cmd/Alt a Enter na
 * tlačítku nebo odkazu (nativní klik) se nechají být.
 */
export function finishBibKeyAction(event: FinishBibKeyEvent): "ignore" | "submit" | "edit" {
  if (event.ctrlKey || event.metaKey || event.altKey) return "ignore";
  const el = (event.target ?? null) as KeyTarget;
  const tag = el && typeof el === "object" && el.tagName ? String(el.tagName).toUpperCase() : "";
  if (el && typeof el === "object" && el.id === FINISH_BIB_INPUT_ID) return "ignore";
  const editable = Boolean(el && typeof el === "object" && el.isContentEditable);
  if (editable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return "ignore";
  if (event.key === "Enter") return tag === "BUTTON" || tag === "A" ? "ignore" : "submit";
  if (/^\d$/.test(event.key)) return "edit";
  if (event.key === "Backspace" || event.key === "Delete" || event.key === "Escape") return "edit";
  return "ignore";
}

/** Úprava čísla klávesou (Delete = smazat vše jako Esc). */
export function sanitizeFinishBibInput(value: string, key: string): string {
  return applyBibKey(value, key === "Delete" ? "Escape" : key);
}

/** Text z pole čísla: jen číslice, nejvýš 3, bez úvodních nul. */
export function typedFinishBib(raw: string): string {
  return raw.replace(/\D/g, "").replace(/^0+/, "").slice(0, 3);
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

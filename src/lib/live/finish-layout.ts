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

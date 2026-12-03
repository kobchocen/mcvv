/**
 * Hodiny na tabletu Předstart (#376).
 *
 * Oswald (display písmo obrazovky) nemá OpenType rys `tnum`, takže CSS
 * `font-variant-numeric: tabular-nums` je no-op. Cifra 1 je v Bold 0,385 em,
 * 0 je 0,55 em – při centrovaném zápisu hodiny vteřinu po vteřině poskakují.
 * Formát je proto vždy pevné `HH:MM:SS` (ASCII) a v UI se každý znak kreslí
 * do boxu o šířce nejširší cifry / dvojtečky.
 */
export function formatPredstartClock(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Prague",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}:${get("second").padStart(2, "0")}`;
}

/** Znaky hodin nebo odpočtu pro pevné glyph boxy. */
export function predstartGlyphs(text: string): string[] {
  return Array.from(text);
}

/** Krátký odpočet do hodiny (`−59:59`, `+0:03`, `0:00`) – kreslit v glyph boxech. */
export function isPredstartClockCountdown(text: string): boolean {
  return /^[+\u2212-]?\d{1,2}:\d{2}$/.test(text);
}

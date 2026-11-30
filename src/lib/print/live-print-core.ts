/**
 * Průběžný tisk z cíle (Pavel 29. 11.): jako stopky s tiskárnou – každý zápis stanice se
 * hned vytiskne jedním řádkem. Tiskne se z lokální fronty zařízení (nezávisle na síti):
 * co je vytištěné, si stanice pamatuje podle klíče zápisu, takže po výpadku tiskárny nebo
 * obnovení stránky dotiskne přesně to, co chybí, ve stejném pořadí.
 * Čistá logika (řádky, ESC/POS, fronta), bez Web Serial / Bluetooth / USB.
 */
import {
  THERMAL_COLS,
  fitThermalLine,
  toThermalAscii,
  type ThermalWidthMm,
} from "@/lib/print/escpos-core";

const PUNCTUATION: Record<string, string> = {
  "·": "-",
  "–": "-",
  "—": "-",
  "„": '"',
  "“": '"',
  "”": '"',
  "‚": "'",
  "‘": "'",
  "’": "'",
  "…": "...",
  "×": "x",
  "\u00a0": " ",
};

/**
 * Jen tisknutelné ASCII: čeština bez diakritiky (jako záložní tisk), typografické znaky
 * nahradit, zbytek „?“ – UTF-8 bajty by levná tiskárna vytiskla jako nesmysl.
 */
export function livePrintAscii(text: string): string {
  return [...toThermalAscii(text)]
    .map((char) => PUNCTUATION[char] ?? (/^[\x20-\x7e]$/.test(char) ? char : "?"))
    .join("");
}

export type LivePrintKind = "watch" | "bibs";

/** Zápis stanice, jak ho drží fronta zařízení (podmnožina StationRecord). */
export type LivePrintRecord = {
  id: string;
  kind: "punch" | "bib";
  at: number;
  bib?: number | null;
  state: string;
};

export type LivePrintJob = {
  /** Unikátní klíč tisku: `rec:<id>` (zápis), `del:<id>` (smazání), `hdr:<session>`. */
  key: string;
  lines: string[];
};

export type LivePrintHeader = {
  station: string;
  operator: string;
  year: number;
  test: boolean;
  startedAt: string;
};

/** Hlavička průběžného tisku (stanice, obsluha, ročník, za testu TEST 9026). */
export function livePrintHeaderLines(header: LivePrintHeader, width: ThermalWidthMm): string[] {
  const cols = THERMAL_COLS[width];
  const rule = "=".repeat(cols);
  const lines = [
    rule,
    header.test ? `TEST ${header.year} - NEOSTRY` : `Rocnik ${header.year}`,
    header.station,
    `Obsluha: ${header.operator}`,
    `Start tisku: ${header.startedAt}`,
    rule,
  ];
  return lines.map((line) => fitThermalLine(livePrintAscii(line), cols));
}

/** Řádek zápisu: Stopky `#12  09:05:03.4`, Čísla `123  09:05:03.4`. */
export function livePrintRecordLine(
  record: LivePrintRecord,
  position: number,
  clock: string,
  width: ThermalWidthMm,
): string {
  const cols = THERMAL_COLS[width];
  const text =
    record.kind === "punch"
      ? `#${String(position).padEnd(4)} ${clock}`
      : `${String(record.bib ?? "?").padStart(3)}  ${clock}  (#${position})`;
  return fitThermalLine(text, cols);
}

/** Řádek smazání / opravy: `SMAZANO #12 09:05:03.4` nebo `SMAZANO c.123 (#4)`. */
export function livePrintDeleteLine(
  record: LivePrintRecord,
  position: number,
  clock: string,
  width: ThermalWidthMm,
): string {
  const cols = THERMAL_COLS[width];
  const text =
    record.kind === "punch"
      ? `SMAZANO #${position} ${clock}`
      : `SMAZANO c.${record.bib ?? "?"} (#${position}) ${clock}`;
  return fitThermalLine(text, cols);
}

/**
 * Co ještě nebylo vytištěno, v pořadí tisku: nejdřív zápisy podle času, smazání za nimi
 * v pořadí času zápisu. Pořadí (#) je pořadí zápisu na této stanici (lokální, nezávislé
 * na síti); smazané zápisy číslo nemění, aby papír seděl s obrazovkou při zápisu.
 */
export function livePrintPending(
  records: readonly LivePrintRecord[],
  printed: ReadonlySet<string>,
  clock: (ms: number) => string,
  width: ThermalWidthMm,
): LivePrintJob[] {
  const ordered = [...records]
    .filter((r) => r.state !== "rejected")
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const position = new Map(ordered.map((r, index) => [r.id, index + 1]));
  const jobs: LivePrintJob[] = [];
  for (const record of ordered) {
    const key = `rec:${record.id}`;
    if (!printed.has(key)) {
      jobs.push({
        key,
        lines: [livePrintRecordLine(record, position.get(record.id) ?? 0, clock(record.at), width)],
      });
    }
  }
  for (const record of ordered) {
    if (record.state !== "deleted") continue;
    const key = `del:${record.id}`;
    if (!printed.has(key)) {
      jobs.push({
        key,
        lines: [livePrintDeleteLine(record, position.get(record.id) ?? 0, clock(record.at), width)],
      });
    }
  }
  return jobs;
}

/** Klíče všeho, co už ve frontě je – při zapnutí se historie znovu netiskne. */
export function livePrintBaseline(records: readonly LivePrintRecord[]): string[] {
  const keys: string[] = [];
  for (const record of records) {
    keys.push(`rec:${record.id}`);
    if (record.state === "deleted") keys.push(`del:${record.id}`);
  }
  return keys;
}

/**
 * ESC/POS jednoho tisku: bez inicializace a ořezu (průběžná páska), jen text a LF.
 * Čeština se přepisuje bez diakritiky (stejně jako záložní tisk) – CP852 neumí každá
 * levná tiskárna a ASCII je čitelné vždy. `init` jen u hlavičky (ESC @ a CP852).
 */
export function liveEscPos(lines: readonly string[], init = false): Uint8Array {
  const enc = new TextEncoder();
  const head = init ? [0x1b, 0x40, 0x1b, 0x74, 0x12, 0x1b, 0x61, 0x00] : [];
  const body = enc.encode(lines.map((line) => `${livePrintAscii(line)}\n`).join(""));
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0);
  out.set(body, head.length);
  return out;
}

export const LIVE_PRINT_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const;
export type LivePrintBaud = (typeof LIVE_PRINT_BAUD_RATES)[number];
export const LIVE_PRINT_DEFAULT_BAUD: LivePrintBaud = 9600;

export type LivePrintTransport = "serial" | "bluetooth" | "usb";

export type LivePrintSettings = {
  enabled: boolean;
  transport: LivePrintTransport;
  baud: LivePrintBaud;
  width: ThermalWidthMm;
};

/** Výchozí: COM port (Web Serial) všude, kde ho prohlížeč umí (Chrome/Edge na PC). */
export function defaultLivePrintSettings(hasSerial: boolean): LivePrintSettings {
  return {
    enabled: false,
    transport: hasSerial ? "serial" : "bluetooth",
    baud: LIVE_PRINT_DEFAULT_BAUD,
    width: 58,
  };
}

/** Načtení nastavení z localStorage (poškozená / stará hodnota = výchozí). */
export function parseLivePrintSettings(raw: string | null, hasSerial: boolean): LivePrintSettings {
  const base = defaultLivePrintSettings(hasSerial);
  if (!raw) return base;
  try {
    const value = JSON.parse(raw) as Partial<LivePrintSettings>;
    return {
      enabled: value.enabled === true,
      transport:
        value.transport === "serial" || value.transport === "bluetooth" || value.transport === "usb"
          ? value.transport
          : base.transport,
      baud: (LIVE_PRINT_BAUD_RATES as readonly number[]).includes(Number(value.baud))
        ? (Number(value.baud) as LivePrintBaud)
        : base.baud,
      width: value.width === 80 ? 80 : 58,
    };
  } catch {
    return base;
  }
}

/** Klíč localStorage: nastavení a vytištěné zápisy zvlášť pro ročník, účet a stanici. */
export function livePrintStorageKey(
  part: "settings" | "printed",
  year: number,
  userId: number,
  kind: LivePrintKind,
): string {
  return `mcvv.finishPrint.${part}.${year}.${userId}.${kind}`;
}

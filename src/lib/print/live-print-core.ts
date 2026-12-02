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
import { formatRaceTime } from "@/lib/utils";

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
  /** Další klíče, které se po úspěšném tisku označí za vytištěné (stav řádku Čísel). */
  also?: string[];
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

/**
 * Řádek zápisu Stopek: `#12  09:05:03.4`. Jen pro Stopky – Čísla mají vlastní řádek
 * (`livePrintBibLine`: pořadí ze stopek, čas v cíli, číslo, jméno, výsledný čas).
 */
export function livePrintRecordLine(
  record: LivePrintRecord,
  position: number,
  clock: string,
  width: ThermalWidthMm,
): string {
  void record;
  return fitThermalLine(`#${String(position).padEnd(4)} ${clock}`, THERMAL_COLS[width]);
}

/** Řádek smazání kliku Stopek: `SMAZANO #12 09:05:03.4` (Čísla: `livePrintBibDeleteLine`). */
export function livePrintDeleteLine(
  record: LivePrintRecord,
  position: number,
  clock: string,
  width: ThermalWidthMm,
): string {
  void record;
  return fitThermalLine(`SMAZANO #${position} ${clock}`, THERMAL_COLS[width]);
}

/**
 * Co ještě nebylo vytištěno u Stopek, v pořadí tisku: nejdřív zápisy podle času, smazání za nimi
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

// ---------------------------------------------------------------------------
// Čísla (Pavel 2. 12.): řádek = výsledek doběhu, ne pořadí tisku. Pořadí a čas v cíli jsou
// ze společné fronty Stopek (stejný řádek, jaký ukazuje obrazovka), ne čas zadání čísla.

/** Řádek fronty Čísel, jak ho vidí obsluha (pořadí ze stopek, čas kliku, číslo, jméno, čas). */
export type LivePrintBibRow = {
  /** Pořadí doběhu ve společné frontě (stopky). */
  position: number;
  /** Okamžik kliku stopek (ms) – čas v cíli; null = číslo zatím bez kliku. */
  punchedAt: number | null;
  /** Startovní číslo; null = prázdné / nečitelné. */
  bib: number | null;
  /** Jméno ze startovky (null = číslo není ve startovce / zatím neznámé). */
  name: string | null;
  /** Čistý čas v sekundách (null = nelze spočítat). */
  time: number | null;
  /** Id našeho zápisu čísla (řádky cizích zápisů a řádky bez čísla sem nepatří). */
  recordId: string | null;
  /** Server zápis zná (jméno a čas jsou z něj); false = číslo ještě není odeslané. */
  confirmed: boolean;
};

/** Zdrojový řádek fronty z obrazovky (podmnožina `PairingViewRow`). */
export type LivePrintViewRow = {
  position: number;
  punchedAt: number | null;
  bib: number | null;
  bibKey?: string | null;
  runnerName?: string | null;
  time?: number | null;
  pendingBib: number | null;
  pendingRecordId?: string | null;
};

/** Řádky fronty Čísel (obrazovka) → řádky tisku. Číslo čekající na odeslání je nepotvrzené. */
export function livePrintBibRows(view: readonly LivePrintViewRow[]): LivePrintBibRow[] {
  return view.map((row) => {
    const pending = Boolean(row.pendingRecordId);
    return {
      position: row.position,
      punchedAt: row.punchedAt,
      bib: row.bib ?? row.pendingBib,
      name: row.runnerName ?? null,
      time: row.time ?? null,
      recordId: row.pendingRecordId ?? row.bibKey ?? null,
      confirmed: !pending && Boolean(row.bibKey),
    };
  });
}

/** Zástupný čas v cíli a výsledný čas, když chybí (nespárováno / nelze spočítat). */
export const LIVE_PRINT_NO_CLOCK = "--:--:--.-";
export const LIVE_PRINT_NO_RESULT = "--:--";
/** Šířky sloupců řádku Čísel: pořadí, čas v cíli, číslo. */
const BIB_POS_WIDTH = 3;
const BIB_CLOCK_WIDTH = 10;
const BIB_NUMBER_WIDTH = 3;
const BIB_RESULT_MIN_WIDTH = 5;

/**
 * Řádek Čísel přesně na šířku papíru (80 mm = 48, 58 mm = 32 znaků):
 * `pořadí  čas v cíli  číslo  jméno (ořez, ASCII)  výsledný čas`
 * `  1 09:05:03.4 123 Jan Novak               45:12`
 * Jméno se ořízne tak, aby řádek nikdy nepřetekl; výsledný čas je zarovnaný vpravo.
 */
export function livePrintBibLine(
  row: Pick<LivePrintBibRow, "position" | "punchedAt" | "bib" | "name" | "time">,
  clock: (ms: number) => string,
  width: ThermalWidthMm,
): string {
  const cols = THERMAL_COLS[width];
  const pos = String(row.position).padStart(BIB_POS_WIDTH);
  const at = (row.punchedAt === null ? LIVE_PRINT_NO_CLOCK : clock(row.punchedAt)).slice(
    0,
    BIB_CLOCK_WIDTH,
  );
  const bib = String(row.bib ?? "?").padStart(BIB_NUMBER_WIDTH);
  const result = row.time === null ? LIVE_PRINT_NO_RESULT : formatRaceTime(row.time);
  const resultWidth = Math.max(BIB_RESULT_MIN_WIDTH, result.length);
  const fixed = BIB_POS_WIDTH + 1 + BIB_CLOCK_WIDTH + 1 + BIB_NUMBER_WIDTH + 1 + 1 + resultWidth;
  const nameWidth = Math.max(0, cols - fixed);
  const name = livePrintAscii(row.name ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, nameWidth)
    .padEnd(nameWidth);
  return fitThermalLine(
    `${pos} ${at.padEnd(BIB_CLOCK_WIDTH)} ${bib} ${name} ${result.padStart(resultWidth)}`,
    cols,
  );
}

/** Smazané číslo: `SMAZANO c.123` (řádky za ním se případně vytisknou znovu jako OPRAVA). */
export function livePrintBibDeleteLine(
  record: Pick<LivePrintRecord, "bib">,
  width: ThermalWidthMm,
): string {
  return fitThermalLine(`SMAZANO c.${record.bib ?? "?"}`, THERMAL_COLS[width]);
}

/** Řádek opravy nad opraveným řádkem (pořadí / čas / číslo / jméno se po opravě změnily). */
export const LIVE_PRINT_FIX_LABEL = "OPRAVA (plati tento radek):";

/** Otisk obsahu řádku (nezávislý na šířce papíru), podle něj se pozná, že se řádek změnil. */
export function livePrintBibSignature(
  row: Pick<LivePrintBibRow, "position" | "punchedAt" | "bib" | "name" | "time">,
): string {
  const text = `${row.position}|${row.punchedAt ?? ""}|${row.bib ?? ""}|${row.name ?? ""}|${row.time ?? ""}`;
  let hash = 5381;
  for (const char of text) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

/** Jak dlouho se čeká na potvrzení serverem, než se číslo vytiskne i bez jména a výsledku. */
export const LIVE_PRINT_BIB_GRACE_MS = 30_000;

const SIG_KEY = /^sig:(.+):(\d+):([0-9a-z]+)$/;

/**
 * Co ještě nebylo vytištěno u stanice Čísla. Řádek = pořadí ze stopek, čas v cíli (klik
 * stopek, ne čas zadání čísla), číslo, jméno a výsledný čas – tentýž řádek jako na obrazovce.
 * - Číslo bez kliku stopek se netiskne, dokud klik nepřijde (papír nemá řádek bez času);
 *   ostatní řádky tisk nezdržují.
 * - Tiskne se po potvrzení serverem (jméno a výsledný čas jsou ze serveru). Při výpadku sítě
 *   se po `graceMs` vytiskne i nepotvrzený řádek (jméno a čas zástupně) a po obnovení spojení
 *   se jeho změna vytiskne jako OPRAVA.
 * - Posun pořadí (smazání / přehození / oprava čísla) změní už vytištěný řádek → OPRAVA.
 * - Smazané číslo, které už je na papíře, dostane řádek SMAZANO.
 * Pořadí úloh: řádky podle pořadí ze stopek, smazání nakonec.
 */
export function livePrintBibsPending(
  records: readonly LivePrintRecord[],
  rows: readonly LivePrintBibRow[],
  printed: ReadonlySet<string>,
  clock: (ms: number) => string,
  width: ThermalWidthMm,
  now: number,
  graceMs: number = LIVE_PRINT_BIB_GRACE_MS,
): LivePrintJob[] {
  const own = records.filter((r) => r.kind === "bib");
  const rowById = new Map<string, LivePrintBibRow>();
  for (const row of rows) if (row.recordId) rowById.set(row.recordId, row);
  // historie otisků vytištěných řádků (Set drží pořadí vkládání → poslední vyhrává)
  const history = new Map<string, { count: number; last: string }>();
  for (const key of printed) {
    const match = SIG_KEY.exec(key);
    if (!match) continue;
    const prev = history.get(match[1]!);
    history.set(match[1]!, { count: (prev?.count ?? 0) + 1, last: match[3]! });
  }
  const live = own
    .filter((r) => r.state !== "rejected" && r.state !== "deleted")
    .map((record) => ({ record, row: rowById.get(record.id) }))
    .filter(
      (item): item is { record: LivePrintRecord; row: LivePrintBibRow } =>
        item.row !== undefined && item.row.punchedAt !== null,
    )
    .sort((a, b) => a.row.position - b.row.position || a.record.id.localeCompare(b.record.id));
  const jobs: LivePrintJob[] = [];
  for (const { record, row } of live) {
    if (!row.confirmed && now - record.at < graceMs) continue;
    const signature = livePrintBibSignature(row);
    const line = livePrintBibLine(row, clock, width);
    const seen = history.get(record.id);
    if (!printed.has(`rec:${record.id}`)) {
      jobs.push({
        key: `rec:${record.id}`,
        lines: [line],
        also: [`sig:${record.id}:0:${signature}`],
      });
    } else if (seen && seen.last !== signature) {
      jobs.push({
        key: `sig:${record.id}:${seen.count}:${signature}`,
        lines: [fitThermalLine(LIVE_PRINT_FIX_LABEL, THERMAL_COLS[width]), line],
      });
    }
  }
  for (const record of [...own].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))) {
    if (record.state !== "deleted") continue;
    if (!printed.has(`rec:${record.id}`) || printed.has(`del:${record.id}`)) continue;
    jobs.push({ key: `del:${record.id}`, lines: [livePrintBibDeleteLine(record, width)] });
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

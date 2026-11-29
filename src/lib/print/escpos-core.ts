/**
 * ESC/POS pro záložní tisk z cíle (MD-49 bod 24): 58 mm (Cashino) a 80 mm (Epson TM-T20).
 * Čistá stavba bytů a textových řádků, bez Web Bluetooth / WebUSB.
 */
export const THERMAL_WIDTHS = [58, 80] as const;
export type ThermalWidthMm = (typeof THERMAL_WIDTHS)[number];

/** Počet znaků na řádek (písmo Font A, 12×24). */
export const THERMAL_COLS: Record<ThermalWidthMm, number> = { 58: 32, 80: 48 };

export type FinishPrintKind = "watch" | "bibs";

export type FinishPrintRow = {
  clock: string;
  value: string;
  pending?: boolean;
};

export type FinishPrintDocument = {
  title: string;
  kindLabel: string;
  year: number;
  operator: string;
  printedAt: string;
  total: number;
  pending: number;
  rows: readonly FinishPrintRow[];
};

function encoder(): TextEncoder {
  return new TextEncoder();
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

const DIACRITICS: Record<string, string> = {
  á: "a",
  ä: "a",
  č: "c",
  ď: "d",
  é: "e",
  ě: "e",
  í: "i",
  ň: "n",
  ó: "o",
  ö: "o",
  ř: "r",
  š: "s",
  ť: "t",
  ú: "u",
  ů: "u",
  ü: "u",
  ý: "y",
  ž: "z",
  Á: "A",
  Ä: "A",
  Č: "C",
  Ď: "D",
  É: "E",
  Ě: "E",
  Í: "I",
  Ň: "N",
  Ó: "O",
  Ö: "O",
  Ř: "R",
  Š: "S",
  Ť: "T",
  Ú: "U",
  Ů: "U",
  Ü: "U",
  Ý: "Y",
  Ž: "Z",
};

/** ASCII bez diakritiky – spolehlivé na Cashino i Epson bez UTF-8. */
export function toThermalAscii(text: string): string {
  return [...text].map((char) => DIACRITICS[char] ?? char).join("");
}

/** Zarovnání / ořez na šířku tiskárny. */
export function fitThermalLine(text: string, cols: number): string {
  const value = text.replaceAll("\r", "").replaceAll("\n", " ").trimEnd();
  if (value.length <= cols) return value;
  return value.slice(0, Math.max(0, cols - 1)) + ".";
}

export function formatFinishPrintLines(doc: FinishPrintDocument, width: ThermalWidthMm): string[] {
  const cols = THERMAL_COLS[width];
  const rule = "-".repeat(cols);
  const lines = [
    doc.title,
    doc.kindLabel,
    `Ročník ${doc.year}`,
    doc.operator,
    doc.printedAt,
    rule,
    `Záznamů: ${doc.total}` + (doc.pending > 0 ? ` (fronta ${doc.pending})` : ""),
    rule,
  ];
  if (doc.rows.length === 0) {
    lines.push("Žádný záznam.");
  } else {
    for (const row of doc.rows) {
      const mark = row.pending ? " *" : "";
      const value = `${row.clock}  ${row.value}${mark}`;
      lines.push(fitThermalLine(value, cols));
    }
  }
  lines.push(rule);
  return lines.map((line) => fitThermalLine(line, cols));
}

/**
 * ESC/POS: inicializace, kódová stránka CP852 (čeština na běžných termálních tiskárnách),
 * text, odřádkování a částečný ořez.
 */
export function buildEscPos(lines: readonly string[], cut = true): Uint8Array {
  const enc = encoder();
  const chunks: Uint8Array[] = [
    Uint8Array.of(0x1b, 0x40), // ESC @ init
    Uint8Array.of(0x1b, 0x74, 0x12), // ESC t 18 = CP852 (pokud tiskárna umí)
    Uint8Array.of(0x1b, 0x61, 0x00), // left align
  ];
  for (const line of lines) {
    chunks.push(enc.encode(`${toThermalAscii(line)}\n`));
  }
  chunks.push(enc.encode("\n\n"));
  if (cut) chunks.push(Uint8Array.of(0x1d, 0x56, 0x41, 0x03)); // GS V A – partial cut
  return concat(chunks);
}

export const EPSON_USB_VENDOR_ID = 0x04b8;
/** TM-T20 / TM-T20II / příbuzné Epson pokladní tiskárny. */
export const EPSON_USB_PRODUCT_IDS = [0x0202, 0x0e15, 0x0e03, 0x0201, 0x0e01] as const;

/** Typické GATT služby Cashino / Xprinter 58 mm (write characteristic se hledá za běhu). */
export const CASHINO_BLE_SERVICES = [
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ac-4401-9d4f-3b6bf4a2e159",
] as const;

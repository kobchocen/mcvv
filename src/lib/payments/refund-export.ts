/**
 * Export příkazů k vrácení startovného: CSV (Excel / ruční příkaz) a ABO typ 1501
 * (příkaz k úhradě, importovatelný ve Fio Internetbankingu). Zdrojový účet je účet závodu.
 *
 * Formát ABO (KPC) podle https://www.fio.cz/docs/cz/struktura-abo.pdf.
 * Řádek UHL1 má 46 znaků před CRLF (48 bajtů s CRLF): UHL1 + DDMMRR + název (20) +
 * číslo komitenta (10 nul na pozicích 31–40) + 001 + 999. Fio IB při kontrole „38 nebo 46“
 * odřízne konce řádků, proto krátká varianta bez komitenta (36 znaků) neprojde.
 * Soubor je čisté ASCII (shodné pro UTF-8 i Windows-1250).
 */
import { BANK_ACCOUNT } from "@/lib/entries/spd";

export type RefundExportRow = {
  year: number;
  registrationId: number;
  name: string | null;
  email: string | null;
  paid: number;
  fee: number;
  refund: number;
  counterAccount: string | null;
  counterName: string | null;
  withdrawnAt: Date | null;
  statusLabel: string;
  vs: string;
};

const CSV_HEADER = [
  "rok",
  "prihlaska",
  "nazev",
  "email",
  "zaplaceno",
  "startovne",
  "k_vraceni",
  "protiucet",
  "protiucet_nazev",
  "datum_odhlasky",
  "stav",
  "vs",
].join(";");

/** Zkrácený název organizace v UHL1, vždy 20 ASCII znaků, doplněný mezerami zprava. */
const UHL1_NAME = "MCVV".padEnd(20, " ");
/** Fio číslo komitenta, vždy 10 číslic; bez přiděleného čísla 10 nul (pozice 31–40). */
const UHL1_KOMITENT = "0000000000";
const UHL1_FILE_FROM = "001";
const UHL1_FILE_TO = "999";
const ACCOUNTING_DEPT = "000";
const EMPTY_KS = "0000";
const PRAGUE_TZ = "Europe/Prague";

function csvCell(value: string | number | null | undefined): string {
  const text = value == null ? "" : String(value);
  if (/[;"\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function isoDate(value: Date | null): string {
  if (!value) return "";
  return value.toISOString().slice(0, 10);
}

/** CSV s BOM, oddělovač středník, datum v ISO (YYYY-MM-DD). */
export function refundsCsv(rows: readonly RefundExportRow[]): string {
  const lines = [
    CSV_HEADER,
    ...rows.map((row) =>
      [
        row.year,
        row.registrationId,
        csvCell(row.name),
        csvCell(row.email),
        row.paid,
        row.fee,
        row.refund,
        csvCell(row.counterAccount),
        csvCell(row.counterName),
        isoDate(row.withdrawnAt),
        csvCell(row.statusLabel),
        csvCell(row.vs),
      ].join(";"),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Rozdělí „2700938285/2010“ nebo „19-2000145399/0800“ na předčíslí, číslo a kód banky. */
export function parseCzechAccount(
  raw: string,
): { prefix: string; number: string; bank: string } | null {
  const text = raw.trim().replaceAll(" ", "");
  const withPrefix = /^(\d{1,6})-(\d{2,10})\/(\d{4})$/.exec(text);
  if (withPrefix) return { prefix: withPrefix[1]!, number: withPrefix[2]!, bank: withPrefix[3]! };
  const plain = /^(\d{2,10})\/(\d{4})$/.exec(text);
  if (plain) return { prefix: "0", number: plain[1]!, bank: plain[2]! };
  return null;
}

function aboAccount(parsed: { prefix: string; number: string }): string {
  return `${parsed.prefix.padStart(6, "0")}-${parsed.number.padStart(10, "0")}`;
}

/** Datum DDMMRR v Europe/Prague (splatnost i datum návěští). */
function ddmmyyPrague(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: PRAGUE_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}${get("month")}${get("year")}`;
}

function hellers(amountCzk: number): number {
  return Math.round(amountCzk * 100);
}

function avMessage(year: number, registrationId: number): string {
  return `AV:Vraceni startovneho MCVV ${year}/${registrationId}`;
}

/**
 * ABO typ 1501 (příkaz k úhradě) pro Fio: UHL1, hlavička souboru `1 1501`, hlavička skupiny,
 * položky, `3 +`, `5 +`. Řádky bez platného protiúčtu nebo s `refund <= 0` se vynechají
 * (zůstanou v CSV k ručnímu doplnění). Částky v haléřích, datum splatnosti v Europe/Prague
 * (nebo předané `due`).
 */
export function refundsAbo(
  rows: readonly RefundExportRow[],
  options: { fromAccount?: string; due?: Date } = {},
): { abo: string; skipped: number } {
  const fromParsed = parseCzechAccount(options.fromAccount ?? BANK_ACCOUNT);
  if (!fromParsed) return { abo: "", skipped: rows.length };
  const from = aboAccount(fromParsed);
  const due = options.due ?? new Date();
  const date = ddmmyyPrague(due);
  const items: { line: string; amount: number }[] = [];
  let skipped = 0;
  for (const row of rows) {
    const toParsed = row.counterAccount ? parseCzechAccount(row.counterAccount) : null;
    const amount = hellers(row.refund);
    if (!toParsed || amount <= 0) {
      skipped += 1;
      continue;
    }
    const vs = (row.vs || "").replace(/\D/g, "").slice(0, 10).padStart(10, "0");
    // SS neuveden → dle specifikace jedna mezera; za ní oddělovač a AV-pole.
    items.push({
      line: `${aboAccount(toParsed)} ${amount} ${vs} ${toParsed.bank}${EMPTY_KS}   ${avMessage(row.year, row.registrationId)}`,
      amount,
    });
  }
  if (items.length === 0) return { abo: "", skipped };

  const total = items.reduce((sum, item) => sum + item.amount, 0);
  // UHL1: 46 znaků před CRLF (48 bajtů s CRLF). Pozice 31–40 = číslo komitenta (10 nul).
  const uhl1 = `UHL1${date}${UHL1_NAME}${UHL1_KOMITENT}${UHL1_FILE_FROM}${UHL1_FILE_TO}`;
  const lines = [
    uhl1,
    `1 1501 ${UHL1_FILE_FROM}${ACCOUNTING_DEPT} ${fromParsed.bank}`,
    `2 ${from} ${total} ${date}`,
    ...items.map((item) => item.line),
    "3 +",
    "5 +",
  ];
  return { abo: `${lines.join("\r\n")}\r\n`, skipped };
}

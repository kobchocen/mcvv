/**
 * Export příkazů k vrácení startovného: CSV (Excel / ruční příkaz) a ABO typ 1501
 * (příkaz k úhradě, běžně importovatelný ve Fio). Zdrojový účet je účet závodu.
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

function aboAccount(raw: string | null): string | null {
  if (!raw) return null;
  const parsed = parseCzechAccount(raw);
  if (!parsed) return null;
  return `${parsed.prefix.padStart(6, "0")}-${parsed.number.padStart(10, "0")}`;
}

function ddmmyy(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yy = String(d.getUTCFullYear()).slice(-2);
  return `${dd}${mm}${yy}`;
}

/**
 * ABO typ 1501 (příkaz k úhradě). Řádky bez platného protiúčtu se vynechají
 * (zůstanou v CSV k ručnímu doplnění). Částky v haléřích, datum splatnosti = dnes UTC.
 */
export function refundsAbo(
  rows: readonly RefundExportRow[],
  options: { fromAccount?: string; due?: Date } = {},
): { abo: string; skipped: number } {
  const from = aboAccount(options.fromAccount ?? BANK_ACCOUNT);
  if (!from) return { abo: "", skipped: rows.length };
  const due = options.due ?? new Date();
  const date = ddmmyy(due);
  const items: string[] = [];
  let skipped = 0;
  for (const row of rows) {
    const to = aboAccount(row.counterAccount);
    if (!to || row.refund <= 0) {
      skipped += 1;
      continue;
    }
    const haliere = Math.round(row.refund * 100);
    const amount = String(haliere).padStart(10, "0");
    const vs = (row.vs || "").replace(/\D/g, "").slice(0, 10).padStart(10, "0");
    // typ 1501: 1501 + účet příkazce + účet příjemce + částka + splatnost + VS
    items.push(`1501 ${from} ${to} ${amount} ${date} ${vs}`);
  }
  if (items.length === 0) return { abo: "", skipped };
  const header = `UHL1${date}MCVV                000000000000000000000000`;
  return { abo: `${header}\r\n${items.join("\r\n")}\r\n`, skipped };
}

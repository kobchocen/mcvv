/**
 * Tisky pro závodní kancelář (MD-47, #398): PDF ve vizuálu tiskových sestav MCVV
 * (tmavý pruh s oficiálním logem, DejaVu Sans s Identity-H pro češtinu, Oswald na nadpisy).
 *
 * 1. Seznam přihlášek (hlavička přihlášky + přihlášení běžci)
 * 2. Abecední seznam závodníků
 * 3. Kategorie s ročníky narození (1 strana A4)
 * 4. Podpisový arch finančních odměn (1 strana A4, muži vlevo, ženy vpravo)
 * 6c. Obálka A4 na hotovost (šablona + souhrn bankovek)
 */
import { jsPDF } from "jspdf";
import { autoTable, type CellDef, type RowInput } from "jspdf-autotable";

import type { ReceiptFonts } from "@/lib/receipts/fonts";

import type { BibFonts } from "./bib-fonts";
import {
  PRINT_HEADER_BAND_COMPACT_MM,
  PRINT_HEADER_BAND_MM,
  drawOfficialLogo,
  officialLogoPrintWidthMm,
  officialLogoSize,
  type OfficialLogoImage,
} from "./official-logo-shared";
import {
  PAYMENT_STATE_LABEL,
  formatKc,
  formatThousands,
  noteTotals,
  notesText,
  prizeList,
  prizeTotal,
  type CategoryYearsRow,
  type PaymentState,
  type PrizeCategory,
  type SignaturePage,
} from "./office-core";

const FONT = "DejaVu";
const DISPLAY = "Oswald";
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const SITE = "www.mcvv.org";

type Rgb = [number, number, number];
const INK: Rgb = [15, 42, 28];
const ACCENT: Rgb = [177, 61, 12];
const ORANGE: Rgb = [251, 93, 30];
const MUTED: Rgb = [93, 109, 99];
const PAPER: Rgb = [244, 247, 243];
const LINE: Rgb = [205, 216, 207];
const GLUE: Rgb = [238, 244, 238];
const DUE: Rgb = [180, 30, 30];
const WHITE: Rgb = [255, 255, 255];

export type OfficeFonts = { text: ReceiptFonts; display: BibFonts };
export type OfficeLogos = { dark: OfficialLogoImage; light: OfficialLogoImage };

export type OfficeMeta = {
  year: number;
  /** Ročník (34). */
  edition: number;
  /** „neděle 6. 12. 2026“. */
  raceDate: string;
  place: string;
  generatedAt: Date;
};

export type OfficeRunnerRow = {
  bib: number | null;
  time: string;
  name: string;
  birthYear: string;
  club: string;
  categoryName: string;
  fee: number;
};

export type OfficeRegistrationBlock = {
  id: number;
  name: string;
  email: string;
  kind: string;
  clubs: string[];
  state: PaymentState;
  fee: number;
  paid: number;
  due: number;
  overpaid: number;
  rows: OfficeRunnerRow[];
};

export type OfficeAlphabetRow = OfficeRunnerRow & { registrationId: number };

function pragueStamp(date: Date): string {
  return new Intl.DateTimeFormat("cs-CZ", {
    timeZone: "Europe/Prague",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function createDoc(
  fonts: OfficeFonts,
  title: string,
  format: "a4" | "a3" = "a4",
  orientation: "portrait" | "landscape" = "portrait",
): jsPDF {
  const doc = new jsPDF({ unit: "mm", format, orientation, compress: true });
  doc.addFileToVFS("DejaVuSans.ttf", fonts.text.regular);
  doc.addFont("DejaVuSans.ttf", FONT, "normal");
  doc.addFileToVFS("DejaVuSans-Bold.ttf", fonts.text.bold);
  doc.addFont("DejaVuSans-Bold.ttf", FONT, "bold");
  doc.addFileToVFS("Oswald-Medium.ttf", fonts.display.medium);
  doc.addFont("Oswald-Medium.ttf", DISPLAY, "medium");
  doc.addFileToVFS("Oswald-SemiBold.ttf", fonts.display.semibold);
  doc.addFont("Oswald-SemiBold.ttf", DISPLAY, "semibold");
  doc.addFileToVFS("Oswald-Bold.ttf", fonts.display.bold);
  doc.addFont("Oswald-Bold.ttf", DISPLAY, "bold");
  doc.setProperties({ title: `${title} – MCVV`, subject: title, creator: SITE });
  return doc;
}

function put(
  doc: jsPDF,
  value: string,
  x: number,
  y: number,
  options: {
    size?: number;
    bold?: boolean;
    color?: Rgb;
    font?: string;
    style?: string;
    align?: "left" | "right" | "center";
    angle?: number;
  } = {},
) {
  const font = options.font ?? FONT;
  doc.setFont(font, options.style ?? (options.bold ? "bold" : "normal"));
  doc.setFontSize(options.size ?? 10);
  doc.setTextColor(...(options.color ?? INK));
  // Oswald nemá úzkou nezlomitelnou mezeru (U+202F) → běžná mezera.
  const text = font === DISPLAY ? value.replace(/[\u202F\u00A0]/g, " ") : value;
  doc.text(text, x, y, {
    ...(options.align && options.align !== "left" ? { align: options.align } : {}),
    ...(options.angle ? { angle: options.angle } : {}),
  });
}

function eyebrow(meta: OfficeMeta): string {
  return [`${meta.edition}. ročník`, meta.raceDate, meta.place].filter(Boolean).join(" · ");
}

/**
 * Hlavička jako u PDF statistik: tmavý pruh, oficiální logo, „MALÁ CENA VELKÉ VERANDY“,
 * vpravo ročník a nadpis. Na dalších stranách užší pruh. Vrací spodní hranu pruhu.
 */
function header(
  doc: jsPDF,
  meta: OfficeMeta,
  title: string,
  logos: OfficeLogos,
  compact = false,
): number {
  const width = doc.internal.pageSize.getWidth();
  const band = compact ? PRINT_HEADER_BAND_COMPACT_MM : PRINT_HEADER_BAND_MM;
  doc.setFillColor(...INK);
  doc.rect(0, 0, width, band, "F");
  doc.setFillColor(...ACCENT);
  doc.rect(0, band, width, compact ? 1 : 1.4, "F");
  const logoW = officialLogoPrintWidthMm();
  const logoH = officialLogoSize(logoW).height;
  drawOfficialLogo(doc, logos.dark, MARGIN, (band - logoH) / 2, logoW, "mcvv-logo-dark");
  const brandX = MARGIN + logoW + 1;
  if (compact) {
    put(doc, "MALÁ CENA VELKÉ VERANDY", brandX, band / 2 + 1.2, {
      size: 8.5,
      bold: true,
      color: WHITE,
    });
  } else {
    put(doc, "MALÁ CENA", brandX, 15.3, { size: 9.5, bold: true, color: WHITE });
    put(doc, "VELKÉ VERANDY", brandX, 20.6, { size: 9.5, bold: true, color: WHITE });
    put(doc, SITE, brandX, 25.4, { size: 7.5, color: [190, 205, 195] });
  }
  const right = width - MARGIN;
  const maxTitle = width - 2 * MARGIN - 90;
  put(doc, eyebrow(meta).toLocaleUpperCase("cs"), right, compact ? 10.5 : 13, {
    size: compact ? 7 : 8,
    bold: true,
    color: ORANGE,
    align: "right",
  });
  let size = compact ? 15 : 22;
  doc.setFont(FONT, "bold");
  doc.setFontSize(size);
  if (doc.getTextWidth(title) > maxTitle) size = (size * maxTitle) / doc.getTextWidth(title);
  put(doc, title, right, compact ? 19.5 : 24.5, {
    size,
    bold: true,
    color: WHITE,
    align: "right",
  });
  return band + (compact ? 1 : 1.4);
}

function footers(doc: jsPDF, meta: OfficeMeta, left: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(MARGIN, height - 14.5, width - MARGIN, height - 14.5);
    put(doc, left, MARGIN, height - 10, { size: 7.5, color: MUTED });
    const right = `Vygenerováno ${pragueStamp(meta.generatedAt)}${pages > 1 ? ` · strana ${page}/${pages}` : ""}`;
    put(doc, right, width - MARGIN, height - 10, { size: 7.5, color: MUTED, align: "right" });
  }
}

function output(doc: jsPDF): Uint8Array {
  return new Uint8Array(doc.output("arraybuffer"));
}

const TABLE_STYLES = {
  font: FONT,
  fontSize: 8.6,
  cellPadding: { top: 1.05, bottom: 1.05, left: 1.5, right: 1.5 },
  textColor: [22, 28, 24] as Rgb,
  overflow: "ellipsize" as const,
  valign: "middle" as const,
  lineColor: LINE,
};

function summaryLine(doc: jsPDF, text: string, y: number): number {
  put(doc, text, MARGIN, y, { size: 8.8, color: MUTED });
  return y + 2;
}

function lastY(doc: jsPDF, fallback: number): number {
  return (
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback
  );
}

// ---------------------------------------------------------------------------
// 1. Seznam přihlášek
// ---------------------------------------------------------------------------

export function renderRegistrationsListPdf(
  blocks: readonly OfficeRegistrationBlock[],
  meta: OfficeMeta,
  fonts: OfficeFonts,
  logos: OfficeLogos,
): Uint8Array {
  const title = "Seznam přihlášek";
  const doc = createDoc(fonts, title);
  let y = header(doc, meta, title, logos) + 7;
  const runners = blocks.reduce((sum, block) => sum + block.rows.length, 0);
  const fee = blocks.reduce((sum, block) => sum + block.fee, 0);
  const due = blocks.reduce((sum, block) => sum + block.due, 0);
  const unpaid = blocks.filter((block) => block.due > 0).length;
  y = summaryLine(
    doc,
    `Přihlášek ${blocks.length} · běžců ${runners} · startovné ${formatKc(fee)} · ` +
      `zbývá uhradit ${formatKc(due)} (${unpaid} přihl.)`,
    y,
  );
  if (blocks.length === 0) {
    put(doc, "Zatím žádné přihlášky.", MARGIN, y + 10, { size: 11, color: MUTED });
  }
  blocks.forEach((block, index) => {
    const stateColor = block.due > 0 ? DUE : INK;
    const stateText =
      block.due > 0
        ? `${PAYMENT_STATE_LABEL[block.state]} · zbývá ${formatKc(block.due)}`
        : block.overpaid > 0
          ? `Přeplaceno o ${formatKc(block.overpaid)}`
          : PAYMENT_STATE_LABEL[block.state];
    const contact = [block.kind, block.email, block.clubs.join(", ")].filter(Boolean).join(" · ");
    const head: RowInput[] = [
      [
        {
          content: `Přihláška ${block.id}${block.name ? ` · ${block.name}` : ""}`,
          colSpan: 4,
          styles: {
            fillColor: WHITE,
            textColor: INK,
            fontSize: 10.5,
            cellPadding: { top: 1, bottom: 0.4, left: 0, right: 0 },
          },
        },
        {
          content: stateText,
          colSpan: 3,
          styles: {
            fillColor: WHITE,
            textColor: stateColor,
            fontSize: 9,
            halign: "right",
            cellPadding: { top: 1, bottom: 0.4, left: 0, right: 0 },
          },
        },
      ],
      [
        {
          content: contact,
          colSpan: 4,
          styles: {
            fillColor: WHITE,
            textColor: MUTED,
            fontStyle: "normal",
            fontSize: 8,
            cellPadding: { top: 0, bottom: 1.4, left: 0, right: 0 },
          },
        },
        {
          content: `startovné ${formatKc(block.fee)} · uhrazeno ${formatKc(block.paid)}`,
          colSpan: 3,
          styles: {
            fillColor: WHITE,
            textColor: MUTED,
            fontStyle: "normal",
            fontSize: 8,
            halign: "right",
            cellPadding: { top: 0, bottom: 1.4, left: 0, right: 0 },
          },
        },
      ],
      [
        "Číslo",
        "Start",
        "Příjmení a jméno",
        "Roč.",
        "Klub",
        "Kategorie",
        { content: "Startovné", styles: { halign: "right" } },
      ],
    ];
    autoTable(doc, {
      startY: index === 0 ? y + 2 : y + 4,
      theme: "plain",
      pageBreak: "avoid",
      rowPageBreak: "avoid",
      margin: { left: MARGIN, right: MARGIN, top: PRINT_HEADER_BAND_COMPACT_MM + 6, bottom: 20 },
      head,
      body: block.rows.map((row) => [
        row.bib ? String(row.bib) : "—",
        row.time || "—",
        row.name,
        row.birthYear,
        row.club,
        row.categoryName,
        formatKc(row.fee),
      ]),
      showHead: "everyPage",
      styles: TABLE_STYLES,
      headStyles: { font: FONT, fontStyle: "bold", fillColor: INK, textColor: 255, fontSize: 7.8 },
      alternateRowStyles: { fillColor: PAPER },
      columnStyles: {
        0: { cellWidth: 13, halign: "right", fontStyle: "bold" },
        1: { cellWidth: 17, overflow: "visible" },
        2: { cellWidth: 50, fontStyle: "bold" },
        3: { cellWidth: 11, textColor: MUTED },
        4: { cellWidth: "auto", textColor: MUTED },
        5: { cellWidth: 30 },
        6: { cellWidth: 20, halign: "right" },
      },
      willDrawPage: () => {
        if (doc.getCurrentPageInfo().pageNumber > 1) header(doc, meta, title, logos, true);
      },
    });
    y = lastY(doc, y);
  });
  footers(doc, meta, `Závodní kancelář · seznam přihlášek ${meta.year}`);
  return output(doc);
}

// ---------------------------------------------------------------------------
// 2. Abecední seznam závodníků
// ---------------------------------------------------------------------------

export function renderAlphabetListPdf(
  rows: readonly OfficeAlphabetRow[],
  meta: OfficeMeta,
  fonts: OfficeFonts,
  logos: OfficeLogos,
): Uint8Array {
  const title = "Abecední seznam závodníků";
  const doc = createDoc(fonts, title);
  let y = header(doc, meta, title, logos) + 7;
  const numbered = rows.filter((row) => row.bib).length;
  y = summaryLine(doc, `Závodníků ${rows.length} · s číslem ${numbered}`, y);
  if (rows.length === 0) {
    put(doc, "Zatím žádní přihlášení závodníci.", MARGIN, y + 10, { size: 11, color: MUTED });
  } else {
    const groupStarts = new Set<number>();
    let lastInitial = "";
    rows.forEach((row, index) => {
      const initial = row.name.trim().charAt(0).toLocaleUpperCase("cs");
      if (index > 0 && initial !== lastInitial) groupStarts.add(index);
      lastInitial = initial;
    });
    autoTable(doc, {
      startY: y + 2,
      theme: "plain",
      margin: { left: MARGIN, right: MARGIN, top: PRINT_HEADER_BAND_COMPACT_MM + 6, bottom: 20 },
      head: [
        [
          "Příjmení a jméno",
          "Roč.",
          "Klub",
          "Kategorie",
          { content: "Číslo", styles: { halign: "right" } },
          { content: "Přihl.", styles: { halign: "right" } },
        ],
      ],
      body: rows.map((row) => [
        row.name,
        row.birthYear,
        row.club,
        row.categoryName,
        row.bib ? String(row.bib) : "—",
        String(row.registrationId),
      ]),
      styles: TABLE_STYLES,
      headStyles: { font: FONT, fontStyle: "bold", fillColor: INK, textColor: 255, fontSize: 7.8 },
      alternateRowStyles: { fillColor: PAPER },
      columnStyles: {
        0: { cellWidth: 56, fontStyle: "bold" },
        1: { cellWidth: 11, textColor: MUTED },
        2: { cellWidth: "auto", textColor: MUTED },
        3: { cellWidth: 34 },
        4: { cellWidth: 14, halign: "right", fontStyle: "bold", fontSize: 9.6 },
        5: { cellWidth: 13, halign: "right", textColor: MUTED },
      },
      didDrawCell: (data) => {
        if (data.section === "body" && data.column.index === 0 && groupStarts.has(data.row.index)) {
          doc.setDrawColor(150, 168, 156);
          doc.setLineWidth(0.3);
          doc.line(MARGIN, data.cell.y, PAGE_W - MARGIN, data.cell.y);
        }
      },
      willDrawPage: (data) => {
        if (data.pageNumber > 1) header(doc, meta, title, logos, true);
      },
    });
  }
  footers(doc, meta, `Závodní kancelář · abecední seznam ${meta.year}`);
  return output(doc);
}

// ---------------------------------------------------------------------------
// 3. Kategorie s ročníky
// ---------------------------------------------------------------------------

export function renderCategoriesPdf(
  rows: readonly CategoryYearsRow[],
  meta: OfficeMeta,
  fonts: OfficeFonts,
  logos: OfficeLogos,
): Uint8Array {
  const title = "Kategorie a ročníky narození";
  const doc = createDoc(fonts, title);
  let y = header(doc, meta, title, logos) + 7;
  y = summaryLine(
    doc,
    `Věk = ${meta.year} − rok narození (rozhoduje ročník, ne den narození). ` +
      `Přihlášeno celkem ${rows.reduce((sum, row) => sum + row.runners, 0)} závodníků.`,
    y,
  );
  autoTable(doc, {
    startY: y + 3,
    theme: "plain",
    margin: { left: MARGIN, right: MARGIN, bottom: 20 },
    head: [
      [
        "Kód",
        "Kategorie",
        "Ročníky narození",
        "Čísla",
        { content: "Přihl.", styles: { halign: "right" } },
        "Finanční odměny",
      ],
    ],
    body: rows.map((row) => [
      row.id,
      row.name,
      row.years,
      row.bibs,
      String(row.runners),
      row.prizes.length
        ? row.prizes.map((amount) => formatThousands(amount)).join(" / ") + " Kč"
        : "—",
    ]),
    styles: {
      ...TABLE_STYLES,
      fontSize: 10.5,
      cellPadding: { top: 3, bottom: 3, left: 2, right: 2 },
    },
    headStyles: { font: FONT, fontStyle: "bold", fillColor: INK, textColor: 255, fontSize: 8.5 },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: {
      0: { cellWidth: 12, halign: "center", fontStyle: "bold", textColor: ACCENT },
      1: { cellWidth: 40, fontStyle: "bold" },
      2: { cellWidth: 34, fontStyle: "bold" },
      3: { cellWidth: 20, textColor: MUTED },
      4: { cellWidth: 15, halign: "right" },
      5: { cellWidth: "auto", textColor: MUTED, fontSize: 8.6 },
    },
  });
  footers(doc, meta, `Závodní kancelář · kategorie ${meta.year}`);
  return output(doc);
}

// ---------------------------------------------------------------------------
// 4. Podpisový arch finančních odměn
// ---------------------------------------------------------------------------

const SEX_TITLE: Record<"M" | "F", string> = { M: "Muži", F: "Ženy" };
const SIGN_ROW = 8.6;
const SIGN_BAR = 5.8;
const SIGN_SEX = 6.4;
const SIGN_MIN_ROW = 7.2;
const SIGN_GUTTER = 4;
const SIGN_LINE: Rgb = [150, 168, 156];
const WARN: Rgb = [177, 61, 12];

export type SignatureSheetMeta = OfficeMeta & {
  /** Pruh jako na loňském vzoru: „MCVV 2026 · neděle 6. 12. 2026 · Velká Veranda“. */
  banner: string;
  /** Původ jmen (oficiální výsledky / živé / prázdný arch). */
  source: string;
};

function fitLine(doc: jsPDF, text: string, maxWidth: number, size: number, bold = false): string {
  doc.setFont(FONT, bold ? "bold" : "normal");
  doc.setFontSize(size);
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

function signatureColumnHeight(page: SignaturePage, rowH: number, barH: number): number {
  const rows = page.blocks.reduce((sum, block) => sum + block.rows.length, 0);
  return SIGN_SEX + 5 + page.blocks.length * barH + rows * rowH;
}

/**
 * Jeden sloupec (muži nebo ženy): pořadí, odměna, jméno, podpis.
 * `wide` je celá šířka stránky, když je jen jedno pohlaví.
 */
function drawSignatureColumn(
  doc: jsPDF,
  page: SignaturePage,
  left: number,
  width: number,
  top: number,
  rowH: number,
  barH: number,
  wide: boolean,
) {
  const right = left + width;
  const colPlace = left + 2;
  const colAmount = wide ? left + 44 : left + 24;
  const colName = wide ? left + 50 : left + 26;
  const colSign = wide ? left + 118 : right - 27;
  const nameMax = colSign - 2 - colName;
  let y = top;
  doc.setFillColor(...INK);
  doc.rect(left, y, width, SIGN_SEX, "F");
  put(doc, SEX_TITLE[page.sex].toLocaleUpperCase("cs"), left + width / 2, y + SIGN_SEX / 2 + 1.4, {
    size: 9.5,
    bold: true,
    color: WHITE,
    align: "center",
  });
  y += SIGN_SEX + 3.6;
  put(doc, "pořadí", colPlace, y, { size: 6.6, color: MUTED });
  put(doc, "odměna", colAmount, y, { size: 6.6, color: MUTED, align: "right" });
  put(doc, "jméno", colName, y, { size: 6.6, color: MUTED });
  put(doc, "podpis", colSign, y, { size: 6.6, color: MUTED });
  y += 1.8;
  const placeSize = wide ? 9 : 8;
  const nameSize = wide ? 9 : 8;
  for (const block of page.blocks) {
    doc.setFillColor(...INK);
    doc.rect(left, y, width, barH, "F");
    const label = fitLine(
      doc,
      block.name.toLocaleUpperCase("cs"),
      width - 4,
      wide ? 9.5 : 7.8,
      true,
    );
    put(doc, label, left + width / 2, y + barH / 2 + 1.3, {
      size: wide ? 9.5 : 7.8,
      bold: true,
      color: WHITE,
      align: "center",
    });
    y += barH;
    for (const row of block.rows) {
      const base = y + rowH - 2.4;
      put(doc, wide ? `${row.place}. místo` : `${row.place}.`, colPlace, base, { size: placeSize });
      put(doc, formatKc(row.amount), colAmount, base, {
        size: placeSize,
        bold: true,
        align: "right",
      });
      if (row.name) {
        put(doc, fitLine(doc, row.name, nameMax, nameSize, true), colName, base, {
          size: nameSize,
          bold: true,
        });
      }
      if (row.tie) {
        put(doc, "shodný čas", colSign, y + 2.2, {
          size: 5,
          bold: true,
          color: WARN,
        });
      }
      doc.setDrawColor(...SIGN_LINE);
      doc.setLineWidth(0.25);
      doc.setLineDashPattern([0.55, 0.8], 0);
      if (!row.name) doc.line(colName, base + 1.1, colSign - 2, base + 1.1);
      doc.line(colSign, base + 1.1, right - 0.6, base + 1.1);
      doc.setLineDashPattern([], 0);
      y += rowH;
    }
  }
  return y;
}

/** Podpisový arch: muži vlevo a ženy vpravo na jedné A4, jména z výsledků nebo prázdné řádky. */
export function renderPrizeSignaturesPdf(
  pages: readonly SignaturePage[],
  meta: SignatureSheetMeta,
  fonts: OfficeFonts,
  logos: OfficeLogos,
): Uint8Array {
  const title = "Podpisový arch – finanční odměny";
  const doc = createDoc(fonts, title);
  if (pages.length === 0) {
    header(doc, meta, title, logos, true);
    put(doc, "Ročník nemá nastavené finanční odměny.", MARGIN, 50, { size: 11, color: MUTED });
    footers(doc, meta, `Finanční odměny ${meta.year} · podle nastavení ročníku`);
    return output(doc);
  }
  let y = header(doc, meta, title, logos, true) + 4;
  doc.setFillColor(...INK);
  doc.rect(MARGIN, y, CONTENT_W, 8, "F");
  put(doc, meta.banner, PAGE_W / 2, y + 5.6, {
    size: 11,
    bold: true,
    color: WHITE,
    align: "center",
  });
  y += 12.5;
  put(
    doc,
    "Svým podpisem níže potvrzuji, že jsem od pořadatele závodu obdržel(a) finanční odměnu v uvedené výši.",
    PAGE_W / 2,
    y,
    { size: 8, align: "center" },
  );
  y += 5;
  const bottom = PAGE_H - 22;
  const columns = pages.length >= 2;
  const colW = columns ? (CONTENT_W - SIGN_GUTTER) / 2 : CONTENT_W;
  let rowH = SIGN_ROW;
  const needed = Math.max(...pages.map((page) => signatureColumnHeight(page, rowH, SIGN_BAR)));
  if (y + needed > bottom) {
    const rows = Math.max(
      ...pages.map((page) => page.blocks.reduce((sum, block) => sum + block.rows.length, 0)),
      1,
    );
    const bars = Math.max(...pages.map((page) => page.blocks.length), 0);
    const leftover = bottom - y - SIGN_SEX - 5 - bars * SIGN_BAR;
    rowH = Math.max(SIGN_MIN_ROW, leftover / rows);
  }
  if (columns) {
    drawSignatureColumn(doc, pages[0], MARGIN, colW, y, rowH, SIGN_BAR, false);
    drawSignatureColumn(doc, pages[1], MARGIN + colW + SIGN_GUTTER, colW, y, rowH, SIGN_BAR, false);
  } else {
    drawSignatureColumn(doc, pages[0], MARGIN, colW, y, rowH, SIGN_BAR, true);
  }
  put(doc, meta.source, MARGIN, PAGE_H - 19, { size: 7.2, color: MUTED });
  footers(doc, meta, `Finanční odměny ${meta.year} · podle nastavení ročníku`);
  return output(doc);
}

// ---------------------------------------------------------------------------
// 6c. Obálka A4 na hotovost + souhrn bankovek
// ---------------------------------------------------------------------------

const ENV = { w: 172, h: 85, side: 10, top: 36 } as const;

function envelopeGeometry() {
  const x = (PAGE_W - ENV.w) / 2;
  const y0 = 12;
  const ya = y0 + ENV.top;
  const yb = ya + ENV.h;
  const ye = yb + ENV.h;
  return { x, y0, ya, yb, ye };
}

function quadTo(doc: jsPDF, from: [number, number], c: [number, number], to: [number, number]) {
  doc.curveTo(
    from[0] + (2 / 3) * (c[0] - from[0]),
    from[1] + (2 / 3) * (c[1] - from[1]),
    to[0] + (2 / 3) * (c[0] - to[0]),
    to[1] + (2 / 3) * (c[1] - to[1]),
    to[0],
    to[1],
  );
}

function fillPolygon(doc: jsPDF, points: ReadonlyArray<readonly [number, number]>, color: Rgb) {
  doc.setFillColor(...color);
  points.forEach(([px, py], index) => (index === 0 ? doc.moveTo(px, py) : doc.lineTo(px, py)));
  doc.close();
  doc.fill();
}

function checkbox(doc: jsPDF, x: number, y: number, size: number) {
  doc.setDrawColor(...INK);
  doc.setFillColor(...WHITE);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, size, size, 0.5, 0.5, "FD");
}

/** Otočí kreslení o 180° kolem bodu (cx, cy) v mm (zadní díl obálky je vzhůru nohama). */
function rotated180(doc: jsPDF, cx: number, cy: number, draw: () => void) {
  const k = doc.internal.scaleFactor;
  const px = cx * k;
  const py = (doc.internal.pageSize.getHeight() - cy) * k;
  doc.saveGraphicsState();
  doc.setCurrentTransformationMatrix(doc.Matrix(-1, 0, 0, -1, 2 * px, 2 * py));
  draw();
  doc.restoreGraphicsState();
}

function drawEnvelopePage(
  doc: jsPDF,
  categories: readonly PrizeCategory[],
  meta: OfficeMeta,
  logos: OfficeLogos,
) {
  const { x: ex, y0, ya, yb, ye } = envelopeGeometry();
  const { w: ew, side: sf } = ENV;
  const prizes = prizeList(categories);
  const total = prizeTotal(prizes);
  const notes = noteTotals(prizes);

  // lepicí plochy
  fillPolygon(
    doc,
    [
      [ex + ew, ya],
      [ex + ew + sf, ya + 6],
      [ex + ew + sf, yb - 6],
      [ex + ew, yb],
    ],
    GLUE,
  );
  fillPolygon(
    doc,
    [
      [ex, ya],
      [ex - sf, ya + 6],
      [ex - sf, yb - 6],
      [ex, yb],
    ],
    GLUE,
  );
  fillPolygon(
    doc,
    [
      [ex + 22, y0 + 3],
      [ex + ew - 22, y0 + 3],
      [ex + ew - 30, y0 + 13],
      [ex + 30, y0 + 13],
    ],
    [246, 243, 238],
  );
  // obrys střihu
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.moveTo(ex, ya);
  doc.lineTo(ex + 16, y0 + 4);
  quadTo(doc, [ex + 16, y0 + 4], [ex + 20, y0], [ex + 26, y0]);
  doc.lineTo(ex + ew - 26, y0);
  quadTo(doc, [ex + ew - 26, y0], [ex + ew - 20, y0], [ex + ew - 16, y0 + 4]);
  doc.lineTo(ex + ew, ya);
  doc.lineTo(ex + ew + sf, ya + 6);
  doc.lineTo(ex + ew + sf, yb - 6);
  doc.lineTo(ex + ew, yb);
  doc.lineTo(ex + ew, ye);
  doc.lineTo(ex, ye);
  doc.lineTo(ex, yb);
  doc.lineTo(ex - sf, yb - 6);
  doc.lineTo(ex - sf, ya + 6);
  doc.close();
  doc.stroke();
  // přehyby
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([2.2, 1.4], 0);
  doc.line(ex, ya, ex + ew, ya);
  doc.line(ex, yb, ex + ew, yb);
  doc.line(ex, ya, ex, yb);
  doc.line(ex + ew, ya, ex + ew, yb);
  doc.setLineDashPattern([], 0);
  const midY = (ya + yb) / 2;
  put(doc, "LEPIT", ex - sf / 2 + 1, midY, {
    font: DISPLAY,
    style: "semibold",
    size: 7.4,
    color: MUTED,
    align: "center",
    angle: -90,
  });
  put(doc, "LEPIT", ex + ew + sf / 2 - 1, midY, {
    font: DISPLAY,
    style: "semibold",
    size: 7.4,
    color: MUTED,
    align: "center",
    angle: 90,
  });
  put(doc, "ZALEPIT AŽ PO KONTROLE", PAGE_W / 2, y0 + 9.6, {
    font: DISPLAY,
    style: "semibold",
    size: 7.4,
    color: MUTED,
    align: "center",
  });
  put(doc, "přehnout dozadu", PAGE_W / 2, ya - 2.5, { size: 6, color: ACCENT, align: "center" });
  put(doc, "přehnout dozadu", PAGE_W / 2, yb + 3.6, { size: 6, color: ACCENT, align: "center" });

  // přední strana: matice kategorie × umístění
  const fx = ex + 4;
  const fw = ew - 8;
  const top = ya + 3;
  const logoW = 19;
  drawOfficialLogo(doc, logos.light, fx - 1.6, top - 1.6, logoW, "mcvv-logo-light");
  const textX = fx + logoW - 0.6;
  put(doc, `MALÁ CENA VELKÉ VERANDY · ${meta.edition}. ROČNÍK`, textX, top + 3.4, {
    font: DISPLAY,
    style: "semibold",
    size: 7.6,
    color: ACCENT,
  });
  put(
    doc,
    [meta.raceDate, meta.place, "závodní kancelář"].filter(Boolean).join(" · "),
    textX,
    top + 6.7,
    {
      size: 6.2,
      color: MUTED,
    },
  );
  put(doc, "FINANČNÍ ODMĚNY CELKEM", fx + fw, top + 2.2, {
    size: 5.4,
    color: MUTED,
    align: "right",
  });
  put(doc, formatKc(total), fx + fw, top + 8, {
    font: DISPLAY,
    style: "bold",
    size: 15,
    color: ORANGE,
    align: "right",
  });
  let y = top + 9.8;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(fx, y, fx + fw, y);

  const places = Math.max(1, ...categories.map((category) => category.amounts.length));
  const catW = 30;
  const sumW = 16;
  const cellW = (fw - catW - sumW) / places;
  y += 3.6;
  put(doc, "KATEGORIE", fx + 0.8, y, { size: 5.4, bold: true, color: MUTED });
  for (let place = 0; place < places; place += 1) {
    put(doc, `${place + 1}. MÍSTO`, fx + catW + place * cellW + 0.8, y, {
      size: 5.4,
      bold: true,
      color: MUTED,
    });
  }
  put(doc, "CELKEM", fx + fw - 0.8, y, { size: 5.4, bold: true, color: MUTED, align: "right" });
  y += 1;
  doc.setDrawColor(...INK);
  doc.line(fx, y, fx + fw, y);
  const tableBottom = yb - 6.5;
  const rowH = Math.min(6.15, (tableBottom - y) / Math.max(1, categories.length));
  for (const category of categories) {
    put(doc, category.name.toLocaleUpperCase("cs"), fx + 0.8, y + rowH / 2 + 1.1, {
      font: DISPLAY,
      style: "semibold",
      size: 7.2,
    });
    for (let place = 0; place < places; place += 1) {
      const cx = fx + catW + place * cellW;
      const amount = category.amounts[place];
      if (amount === undefined) {
        doc.setFillColor(...GLUE);
        doc.rect(cx, y + 0.15, cellW, rowH - 0.3, "F");
        continue;
      }
      checkbox(doc, cx + 0.8, y + rowH / 2 - 1.6, 3.2);
      put(doc, formatThousands(amount), cx + 5, y + rowH / 2 + 0.3, {
        font: DISPLAY,
        style: "bold",
        size: 8.6,
      });
      put(doc, notesText(amount), cx + 5, y + rowH / 2 + 2.5, { size: 4.6, color: MUTED });
    }
    put(
      doc,
      formatKc(category.amounts.reduce((sum, amount) => sum + amount, 0)),
      fx + fw - 0.8,
      y + rowH / 2 + 1.1,
      {
        font: DISPLAY,
        style: "semibold",
        size: 7.4,
        align: "right",
      },
    );
    y += rowH;
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(fx, y, fx + fw, y);
  }
  put(
    doc,
    `☐ odškrtni při vyplacení · ${prizes.length} odměn v ${categories.length} kategoriích · částky v Kč, pod částkou bankovky`,
    fx,
    y + 3,
    { size: 5.4, color: MUTED },
  );

  // zadní díl (po přehnutí vzhůru nohama → kreslí se otočený o 180°)
  const bx = ex + sf + 3;
  const bw = ew - 2 * sf - 6;
  const by = yb + 6;
  const bh = ENV.h - 44;
  rotated180(doc, bx + bw / 2, by + bh / 2, () => {
    const count = notes.reduce((sum, [, n]) => sum + n, 0);
    put(doc, `HOTOVOST V OBÁLCE · ${formatKc(total)} · ${count} BANKOVEK`, bx + bw / 2, by + 4, {
      font: DISPLAY,
      style: "semibold",
      size: 9.5,
      align: "center",
    });
    doc.setFont(DISPLAY, "bold");
    const chips = notes.map(([value, n]) => {
      doc.setFont(DISPLAY, "bold");
      doc.setFontSize(10);
      const a = doc.getTextWidth(`${n}×`);
      doc.setFont(FONT, "bold");
      doc.setFontSize(7);
      const b = doc.getTextWidth(`${formatThousands(value)} Kč`);
      return { value, n, width: 3.2 + 1.2 + a + 1.2 + b + 3.6 };
    });
    const gap = 2.5;
    const totalW = chips.reduce((sum, chip) => sum + chip.width, 0) + gap * (chips.length - 1);
    let cx = bx + bw / 2 - totalW / 2;
    const cy = by + 8;
    for (const chip of chips) {
      doc.setDrawColor(...LINE);
      doc.setLineWidth(0.25);
      doc.roundedRect(cx, cy, chip.width, 7, 1, 1, "S");
      checkbox(doc, cx + 1.8, cy + 1.9, 3.2);
      put(doc, `${chip.n}×`, cx + 6.2, cy + 4.9, {
        font: DISPLAY,
        style: "bold",
        size: 10,
        color: ORANGE,
      });
      doc.setFont(DISPLAY, "bold");
      doc.setFontSize(10);
      const nW = doc.getTextWidth(`${chip.n}×`);
      put(doc, `${formatThousands(chip.value)} Kč`, cx + 6.2 + nW + 1.2, cy + 4.7, {
        size: 7,
        bold: true,
      });
      cx += chip.width + gap;
    }
    const sig = ["Připravil ____________", "Zkontroloval ____________", "Převzal(a) ____________"];
    sig.forEach((label, index) => {
      put(doc, label, bx + (bw / 3) * (index + 0.5), by + 24, {
        size: 6.8,
        color: MUTED,
        align: "center",
      });
    });
  });

  // návod (odstřihne se)
  let hy = ye + 10;
  put(doc, "JAK OBÁLKU SLOŽIT", 20, hy, { font: DISPLAY, style: "semibold", size: 10 });
  const steps = [
    "Vystřihni po plné černé čáře (tato část s návodem odpadne).",
    "Spodní díl přehni po čárkované lince dozadu za přední stranu s maticí odměn.",
    "Boční chlopně přehni dozadu a přilep na zadní díl.",
    "Vlož hotovost (bankovky nepřekládej), zkontroluj souhrn na zadní straně, podepiš „Připravil / Zkontroloval“,",
    "zavírací chlopeň přehni dozadu a zalep až po kontrole.",
  ];
  hy += 5;
  steps.forEach((step, index) => {
    const label = index < 4 ? `${index + 1}. ` : "    ";
    put(doc, `${label}${step}`, 22, hy, { size: 7.8, color: MUTED });
    hy += 4;
  });
  hy += 2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(22, hy - 1, 31, hy - 1);
  put(doc, "střih", 33, hy, { size: 7.4, color: MUTED });
  doc.setDrawColor(...ORANGE);
  doc.setLineDashPattern([1.6, 1], 0);
  doc.line(52, hy - 1, 61, hy - 1);
  doc.setLineDashPattern([], 0);
  put(doc, "přehyb", 63, hy, { size: 7.4, color: MUTED });
  doc.setFillColor(...GLUE);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.2);
  doc.rect(84, hy - 2.6, 9, 3, "FD");
  put(doc, "lepení", 95, hy, { size: 7.4, color: MUTED });
}

function drawCashSummaryPage(
  doc: jsPDF,
  categories: readonly PrizeCategory[],
  meta: OfficeMeta,
  logos: OfficeLogos,
) {
  const prizes = prizeList(categories);
  const total = prizeTotal(prizes);
  const notes = noteTotals(prizes);
  let y = header(doc, meta, "Hotovost na finanční odměny", logos) + 10;
  put(doc, "VÝBĚR Z BANKY – BANKOVKY", MARGIN, y, { font: DISPLAY, style: "semibold", size: 12 });
  const noteRows: RowInput[] = notes.map(([value, count]) => [
    "",
    formatKc(value),
    `${count}×`,
    formatKc(value * count),
  ]);
  const totalStyle = { fontStyle: "bold" as const, lineWidth: { top: 0.4 }, lineColor: INK };
  noteRows.push([
    { content: "", styles: totalStyle },
    { content: "Celkem", styles: totalStyle },
    { content: `${notes.reduce((sum, [, n]) => sum + n, 0)} ks`, styles: totalStyle },
    { content: formatKc(total), styles: totalStyle },
  ] as CellDef[]);
  autoTable(doc, {
    startY: y + 3,
    theme: "plain",
    margin: { left: MARGIN, right: MARGIN },
    head: [
      [
        "✓",
        "Bankovka",
        { content: "Počet", styles: { halign: "right" } },
        { content: "Hodnota", styles: { halign: "right" } },
      ],
    ],
    body: noteRows,
    styles: {
      ...TABLE_STYLES,
      fontSize: 10.5,
      cellPadding: { top: 2, bottom: 2, left: 1.5, right: 1.5 },
    },
    headStyles: { font: FONT, fontStyle: "bold", fillColor: INK, textColor: 255, fontSize: 8 },
    columnStyles: { 0: { cellWidth: 10 }, 2: { halign: "right" }, 3: { halign: "right" } },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 0 && data.row.index < notes.length) {
        checkbox(doc, data.cell.x + 2, data.cell.y + data.cell.height / 2 - 2, 4);
      }
      if (data.section === "body" && data.column.index === 3) {
        doc.setDrawColor(...LINE);
        doc.setLineWidth(0.15);
        doc.line(
          MARGIN,
          data.cell.y + data.cell.height,
          PAGE_W - MARGIN,
          data.cell.y + data.cell.height,
        );
      }
    },
  });
  y = lastY(doc, y) + 12;
  put(doc, "ROZPIS PODLE KATEGORIÍ", MARGIN, y, { font: DISPLAY, style: "semibold", size: 12 });
  const catRows: RowInput[] = categories.map((category, index) => [
    String(index + 1),
    category.name,
    category.amounts.map((amount) => formatThousands(amount)).join(" / "),
    String(category.amounts.length),
    formatKc(category.amounts.reduce((sum, amount) => sum + amount, 0)),
  ]);
  catRows.push([
    { content: "", styles: totalStyle },
    { content: "Celkem", styles: totalStyle },
    { content: "", styles: totalStyle },
    { content: String(prizes.length), styles: totalStyle },
    { content: formatKc(total), styles: totalStyle },
  ] as CellDef[]);
  autoTable(doc, {
    startY: y + 3,
    theme: "plain",
    margin: { left: MARGIN, right: MARGIN },
    head: [
      [
        "#",
        "Kategorie",
        "Částky podle umístění",
        { content: "Odměn", styles: { halign: "right" } },
        { content: "Částka", styles: { halign: "right" } },
      ],
    ],
    body: catRows,
    styles: {
      ...TABLE_STYLES,
      fontSize: 10,
      cellPadding: { top: 1.8, bottom: 1.8, left: 1.5, right: 1.5 },
    },
    headStyles: { font: FONT, fontStyle: "bold", fillColor: INK, textColor: 255, fontSize: 8 },
    alternateRowStyles: { fillColor: PAPER },
    columnStyles: {
      0: { cellWidth: 10 },
      2: { textColor: MUTED },
      3: { halign: "right", cellWidth: 20 },
      4: { halign: "right", cellWidth: 30 },
    },
  });
  y = lastY(doc, y) + 8;
  const lines = doc.splitTextToSize(
    `Zdroj: nastavení ${meta.edition}. ročníku (Ročníky → finanční odměny). Otevřené kategorie dostávají odměny dospělých, ` +
      "veteránské kategorie odměny veteránů. Bankovky jsou rozepsány od nejvyšší hodnoty.",
    CONTENT_W,
  ) as string[];
  put(doc, lines.join("\n"), MARGIN, y, { size: 8, color: MUTED });
}

export function renderCashEnvelopePdf(
  categories: readonly PrizeCategory[],
  meta: OfficeMeta,
  fonts: OfficeFonts,
  logos: OfficeLogos,
): Uint8Array {
  const doc = createDoc(fonts, "Obálka na finanční odměny");
  drawEnvelopePage(doc, categories, meta, logos);
  doc.addPage("a4", "portrait");
  drawCashSummaryPage(doc, categories, meta, logos);
  doc.setPage(2);
  put(doc, `Finanční odměny ${meta.year} · obálka na hotovost`, MARGIN, PAGE_H - 10, {
    size: 7.5,
    color: MUTED,
  });
  put(doc, `Vygenerováno ${pragueStamp(meta.generatedAt)}`, PAGE_W - MARGIN, PAGE_H - 10, {
    size: 7.5,
    color: MUTED,
    align: "right",
  });
  return output(doc);
}

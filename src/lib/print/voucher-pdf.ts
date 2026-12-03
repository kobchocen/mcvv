/**
 * Poukázky na občerstvení 150 Kč pro pořadatele (MD-117):
 * 1× A4 naležato, 4× A6 s řeznými čarami, vizuál podle schválené předlohy.
 * Dynamicky doplňuje číslo ročníku a datum závodu z aktuálního ročníku.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { jsPDF, GState } from "jspdf";

import {
  drawOfficialLogo,
  OFFICIAL_LOGO_ASPECT,
  type OfficialLogoImage,
} from "./official-logo-shared";
import type { OfficeFonts, OfficeMeta } from "./office-pdf";
import { voucherRaceLine } from "./voucher-core";

const FONT = "DejaVu";
const DISPLAY = "Oswald";
const SITE = "www.mcvv.org";

const PAGE_W = 297;
const PAGE_H = 210;
const CELL_W = 148.5;
const CELL_H = 105;
const PAD = 6;
const CARD_W = 136.5;
const CARD_H = 93;
const RADIUS = 2;
const BAND_H = 21.5;
const BAND_ORANGE_H = 1;
const FOOT_H = 7;
const LOGO_H = 16;
const CONTOUR_VB = { w: 137, h: 66 };
const CONTOUR_OPACITY = 0.28;

type Rgb = [number, number, number];
const FOREST: Rgb = [7, 33, 14];
const ORANGE: Rgb = [251, 93, 30];
const LINE: Rgb = [213, 222, 211];
const MUTED: Rgb = [79, 102, 82];
const CUT: Rgb = [138, 154, 140];
const RULE_BG: Rgb = [248, 240, 232];
const WHITE: Rgb = [255, 255, 255];
const KICKER: Rgb = [214, 223, 214]; // #EEF4EE at 0.88 over #07210E

type ContourPath = { d: string; sw: number };

let contoursCache: ContourPath[] | null = null;

function loadContours(root: string = process.cwd()): ContourPath[] {
  if (!contoursCache) {
    const file = path.join(root, "src", "assets", "print", "refreshment-voucher-contours.json");
    contoursCache = JSON.parse(readFileSync(file, "utf8")) as ContourPath[];
  }
  return contoursCache;
}

function ptMm(pt: number): number {
  return (pt * 25.4) / 72;
}

function charSpace(sizePt: number, em: number): number {
  return ptMm(sizePt * em);
}

function createDoc(fonts: OfficeFonts, title: string): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
  doc.addFileToVFS("DejaVuSans.ttf", fonts.text.regular);
  doc.addFont("DejaVuSans.ttf", FONT, "normal");
  doc.addFileToVFS("DejaVuSans-Bold.ttf", fonts.text.bold);
  doc.addFont("DejaVuSans-Bold.ttf", FONT, "bold");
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
    align?: "left" | "right" | "center";
    tracking?: number;
  } = {},
) {
  const font = options.font ?? FONT;
  const style =
    options.bold === true || (options.bold !== false && font === DISPLAY) ? "bold" : "normal";
  doc.setFont(font, style);
  doc.setFontSize(options.size ?? 10);
  doc.setTextColor(...(options.color ?? FOREST));
  const text = font === DISPLAY ? value.replace(/[\u202F\u00A0]/g, " ") : value;
  if (options.tracking) doc.setCharSpace(options.tracking);
  doc.text(
    text,
    x,
    y,
    options.align && options.align !== "left" ? { align: options.align } : undefined,
  );
  if (options.tracking) doc.setCharSpace(0);
}

function parsePath(d: string): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(d))) {
    pts.push({ x: Number(match[1]), y: Number(match[2]) });
  }
  return pts;
}

function drawContours(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  paths: ContourPath[],
) {
  const sx = w / CONTOUR_VB.w;
  const sy = h / CONTOUR_VB.h;
  const scale = (sx + sy) / 2;
  doc.saveGraphicsState();
  doc.setGState(new GState({ opacity: CONTOUR_OPACITY }));
  doc.setDrawColor(...MUTED);
  doc.setLineCap("round");
  doc.setLineJoin("round");
  for (const path of paths) {
    const pts = parsePath(path.d);
    if (pts.length < 2) continue;
    doc.setLineWidth(path.sw * scale);
    doc.moveTo(x + pts[0]!.x * sx, y + pts[0]!.y * sy);
    for (let i = 1; i < pts.length; i++) {
      doc.lineTo(x + pts[i]!.x * sx, y + pts[i]!.y * sy);
    }
    doc.close();
    doc.stroke();
  }
  doc.restoreGraphicsState();
}

function drawVoucher(
  doc: jsPDF,
  ox: number,
  oy: number,
  meta: Pick<OfficeMeta, "edition" | "raceDate">,
  logo: OfficialLogoImage,
  paths: ContourPath[],
) {
  const x = ox + PAD;
  const y = oy + PAD;
  const bodyY = y + BAND_H;
  const bodyH = CARD_H - BAND_H - FOOT_H;

  doc.setFillColor(...WHITE);
  doc.roundedRect(x, y, CARD_W, CARD_H, RADIUS, RADIUS, "F");

  doc.saveGraphicsState();
  doc.roundedRect(x, y, CARD_W, CARD_H, RADIUS, RADIUS, null);
  doc.clip();
  doc.discardPath();

  const bandFill = BAND_H - BAND_ORANGE_H;
  doc.setFillColor(...FOREST);
  doc.rect(x, y, CARD_W, bandFill, "F");
  doc.setFillColor(...ORANGE);
  doc.rect(x, y + bandFill, CARD_W, BAND_ORANGE_H, "F");

  const inset = 5;
  const logoW = LOGO_H * OFFICIAL_LOGO_ASPECT;
  const logoX = x + CARD_W - inset - logoW;
  const logoY = y + (bandFill - LOGO_H) / 2;
  drawOfficialLogo(doc, logo, logoX, logoY, logoW, "mcvv-logo-dark");

  const textX = x + inset;
  // Baseline hlavičky podle schválené předlohy (od horního okraje poukázky).
  put(doc, "MALÁ CENA VELKÉ VERANDY · CHOCEŇ", textX, y + 8.12, {
    size: 6.4,
    bold: true,
    color: KICKER,
    tracking: charSpace(6.4, 0.16),
  });
  put(doc, "POUKÁZKA NA OBČERSTVENÍ", textX, y + 14.9, {
    size: 16,
    font: DISPLAY,
    color: WHITE,
    tracking: charSpace(16, 0.02),
  });

  drawContours(doc, x, bodyY, CARD_W, bodyH, paths);

  // 150 Kč a popis — baseline podle schválené předlohy.
  const valSize = 52;
  put(doc, "150 Kč", x + inset, bodyY + 20.25, {
    size: valSize,
    font: DISPLAY,
    color: ORANGE,
    tracking: charSpace(valSize, -0.01),
  });
  put(doc, "PRO POŘADATELE", x + inset, bodyY + 25.9, {
    size: 11.5,
    bold: true,
    tracking: charSpace(11.5, 0.14),
  });

  // č. ________ + razítko
  const rightW = 40;
  const rightX = x + CARD_W - inset - rightW;
  const noY = bodyY + 8.05;
  put(doc, "č.", rightX, noY, { size: 10, bold: true });
  const noLineX = rightX + doc.getTextWidth("č.") + 1.5;
  doc.setDrawColor(...FOREST);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([], 0);
  doc.line(noLineX, noY, rightX + rightW, noY);

  const stampY = bodyY + 12.97;
  const stampH = 26;
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...CUT);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([1.4, 1.1], 0);
  doc.roundedRect(rightX, stampY, rightW, stampH, 1.5, 1.5, "FD");
  doc.setLineDashPattern([], 0);
  put(doc, "RAZÍTKO / PODPIS", rightX + rightW / 2, stampY + stampH - 1.5, {
    size: 6.6,
    bold: true,
    color: CUT,
    align: "center",
    tracking: charSpace(6.6, 0.1),
  });

  // Řádek ročníku
  const race = voucherRaceLine(meta.edition, meta.raceDate);
  const raceBottom = bodyY + bodyH - 12.2;
  const raceLineH = 1.6 + ptMm(7.9) * 1.3;
  const raceTop = raceBottom - raceLineH;
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.5);
  doc.line(x + inset, raceTop, x + inset + 86, raceTop);
  put(doc, race, x + inset, raceTop + 1.6 + ptMm(7.9) * 0.78, { size: 7.9, bold: true });

  // Podmínky
  const ruleH = 1.3 * 2 + ptMm(6.8) * 1.2;
  const ruleY = bodyY + bodyH - 2.2 - ruleH;
  const ruleX = x + inset;
  const ruleW = CARD_W - 2 * inset;
  doc.setFillColor(...RULE_BG);
  doc.rect(ruleX, ruleY, ruleW, ruleH, "F");
  doc.setFillColor(...ORANGE);
  doc.rect(ruleX, ruleY, 0.8, ruleH, "F");
  put(
    doc,
    "Platí pouze v den závodu v občerstvení na Velké Verandě. Nelze proplatit v hotovosti.",
    ruleX + 2.5,
    ruleY + 1.3 + ptMm(6.8) * 0.8,
    { size: 6.8, bold: false, color: MUTED },
  );

  // Patička
  const footY = y + CARD_H - FOOT_H;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.2);
  doc.line(x + inset, footY, x + CARD_W - inset, footY);
  const footTextY = footY + FOOT_H / 2 + ptMm(6.8) * 0.3;
  put(doc, "K.O.B. Choceň", x + inset, footTextY, { size: 6.8, bold: true, color: MUTED });
  put(doc, "mcvv.org", x + CARD_W - inset, footTextY, {
    size: 6.8,
    bold: false,
    color: CUT,
    align: "right",
  });

  doc.restoreGraphicsState();

  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.setLineDashPattern([], 0);
  doc.roundedRect(x, y, CARD_W, CARD_H, RADIUS, RADIUS, "S");
}

function drawCutLines(doc: jsPDF) {
  doc.setDrawColor(...CUT);
  doc.setLineWidth(0.15);
  doc.setLineDashPattern([1.8, 1.2], 0);
  doc.line(CELL_W, 0, CELL_W, PAGE_H);
  doc.line(0, CELL_H, PAGE_W, CELL_H);
  doc.setLineDashPattern([], 0);
}

export function renderRefreshmentVouchersPdf(
  meta: Pick<OfficeMeta, "year" | "edition" | "raceDate">,
  fonts: OfficeFonts,
  logo: OfficialLogoImage,
  root: string = process.cwd(),
): Uint8Array {
  const paths = loadContours(root);
  const title = `Poukázky na občerstvení 150 Kč ${meta.year}`;
  const doc = createDoc(fonts, title);
  const cells: [number, number][] = [
    [0, 0],
    [CELL_W, 0],
    [0, CELL_H],
    [CELL_W, CELL_H],
  ];
  for (const [ox, oy] of cells) {
    drawVoucher(doc, ox, oy, meta, logo, paths);
  }
  drawCutLines(doc);
  return new Uint8Array(doc.output("arraybuffer"));
}

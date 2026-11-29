/**
 * Poukázky na finanční odměny (MD-47 bod 6c): 1 poukázka = 1 list A3 naležato, karta
 * 384 × 216 mm (3× schválený mockup 128 × 72 mm), tmavá plocha přesahuje ořez o 3 mm,
 * ořezové značky v okraji. Za každou přední stranou následuje rub (oboustranný tisk).
 * Port návrhu `voucher_v3.py` (Pavel 29. 11. 2026) do jsPDF.
 */
import { GState, type jsPDF } from "jspdf";

import { formatThousands, type Prize } from "./office-core";

/** Rozměr karty v jednotkách návrhu (mm mockupu). */
export const VOUCHER_W = 128;
export const VOUCHER_H = 72;
/** Zvětšení mockupu na A3. */
export const VOUCHER_SCALE = 3;
/** Spadávka tmavé plochy za ořez (mm na listu). */
export const VOUCHER_BLEED_MM = 3;
export const A3_W = 420;
export const A3_H = 297;

type Rgb = [number, number, number];
const FOREST: Rgb = [7, 33, 14];
const FOREST_2: Rgb = [14, 51, 24];
const ORANGE: Rgb = [251, 93, 30];
const ORANGE_DARK: Rgb = [177, 61, 12];
const MIST: Rgb = [238, 244, 238];
const BACK_TEXT: Rgb = [41, 75, 49];
const MUTED: Rgb = [79, 102, 82];

/** Vlnovka profilu tratě z návrhu (viewBox 1000 × 112, y dolů). */
const WAVE: ReadonlyArray<readonly [number, number]> = [
  [0, 100.1],
  [10.9, 101.1],
  [21.8, 100.8],
  [32.7, 102],
  [43.5, 102.1],
  [54.4, 96.7],
  [65.3, 81.4],
  [76.2, 65.8],
  [87, 48.9],
  [98, 31.6],
  [108.8, 21.5],
  [119.7, 22.2],
  [130.6, 24.5],
  [141.5, 29.5],
  [152.3, 42.2],
  [163.3, 56],
  [174.1, 70.2],
  [185, 86.3],
  [195.9, 101.9],
  [206.8, 109.4],
  [217.7, 112],
  [228.5, 108.5],
  [239.4, 98.8],
  [250.3, 82.4],
  [261.2, 63],
  [272.1, 46],
  [283, 33.4],
  [293.8, 26.2],
  [304.7, 27.7],
  [315.6, 37.5],
  [326.5, 52],
  [337.3, 67.8],
  [348.3, 81.4],
  [359.1, 89.3],
  [370, 88.1],
  [380.9, 78.6],
  [391.8, 63.7],
  [402.7, 47.7],
  [413.5, 33.9],
  [424.4, 23.3],
  [435.3, 17],
  [446.2, 14],
  [457.1, 12.5],
  [468, 11.6],
  [478.8, 11.7],
  [489.7, 11.1],
  [500.6, 9.7],
  [511.5, 8.6],
  [522.3, 8.1],
  [533.3, 7.8],
  [544.1, 8],
  [555, 8.1],
  [565.9, 7.3],
  [576.8, 5.8],
  [587.7, 3.7],
  [598.6, 1.8],
  [609.4, 0.5],
  [620.3, 0],
  [631.2, 0.7],
  [642.1, 2.7],
  [653, 6.5],
  [663.8, 15.4],
  [674.7, 26.1],
  [685.6, 38.5],
  [696.5, 52.6],
  [707.4, 67.8],
  [718.3, 79.4],
  [729.1, 89.4],
  [740, 98.5],
  [750.9, 106],
  [761.8, 109.3],
  [772.7, 109.1],
  [783.6, 104],
  [794.4, 89.4],
  [805.3, 72.4],
  [816.2, 55.1],
  [827.1, 37.7],
  [838, 24.2],
  [848.8, 17.6],
  [859.7, 12.1],
  [870.6, 8.3],
  [881.5, 7.5],
  [892.4, 8],
  [903.3, 9.5],
  [914.1, 12.8],
  [925.1, 19.3],
  [935.9, 29.4],
  [946.8, 43],
  [957.7, 58.3],
  [968.6, 70.7],
  [979.4, 78.8],
  [990.3, 84],
  [1000, 85.6],
];

export type VoucherAssets = {
  logoDark: { data: Uint8Array; pixelWidth: number; pixelHeight: number };
  logoLight: { data: Uint8Array; pixelWidth: number; pixelHeight: number };
  /** Rodina Oswald zaregistrovaná v dokumentu. */
  display: string;
  /** Rodina DejaVu zaregistrovaná v dokumentu. */
  text: string;
};

type Frame = { x: number; y: number; k: number };

const px = (f: Frame, u: number) => f.x + u * f.k;
const py = (f: Frame, v: number) => f.y + v * f.k;
/** Velikost písma v pt návrhu → pt na listu. */
const pt = (f: Frame, size: number) => size * f.k;
const PT_MM = 25.4 / 72;

function polygon(doc: jsPDF, f: Frame, points: ReadonlyArray<readonly [number, number]>) {
  points.forEach(([u, v], index) => {
    if (index === 0) doc.moveTo(px(f, u), py(f, v));
    else doc.lineTo(px(f, u), py(f, v));
  });
  doc.close();
  doc.fill();
}

function withOpacity(doc: jsPDF, opacity: number, draw: () => void) {
  doc.saveGraphicsState();
  doc.setGState(new GState({ opacity, "stroke-opacity": opacity }));
  draw();
  doc.restoreGraphicsState();
}

/** Text s prostrkáním (charSpace v mm), vrací šířku. */
function spacedWidth(doc: jsPDF, text: string, spacing: number): number {
  return doc.getTextWidth(text) + spacing * Math.max(0, [...text].length - 1);
}

function spacedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: "left" | "center" = "left",
) {
  const width = spacedWidth(doc, text, spacing);
  const left = align === "center" ? x - width / 2 : x;
  doc.text(text, left, y, { charSpace: spacing });
}

/** Matice skewX kolem baseline (úhel jako CSS: záporný = kurzíva). */
function withSkew(doc: jsPDF, degrees: number, baselineMm: number, draw: () => void) {
  const k = doc.internal.scaleFactor;
  const originYPt = (doc.internal.pageSize.getHeight() - baselineMm) * k;
  const c = -Math.tan((degrees * Math.PI) / 180);
  doc.saveGraphicsState();
  doc.setCurrentTransformationMatrix(doc.Matrix(1, 0, c, 1, -c * originYPt, 0));
  draw();
  doc.restoreGraphicsState();
}

function drawLogo(
  doc: jsPDF,
  image: VoucherAssets["logoDark"],
  x: number,
  y: number,
  width: number,
  alias: string,
) {
  const height = width * (image.pixelHeight / image.pixelWidth);
  doc.addImage(image.data, "PNG", x, y, width, height, alias, "FAST");
  return height;
}

function drawWave(doc: jsPDF, f: Frame, top: number, height: number, width: number) {
  // viewBox 1000 × 112 roztažený přes kartu i spadávku (-1 … 129 jednotek návrhu)
  const left = -VOUCHER_BLEED_MM / f.k;
  const span = VOUCHER_W + (2 * VOUCHER_BLEED_MM) / f.k;
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(width * f.k);
  doc.setLineJoin("round");
  WAVE.forEach(([wx, wy], index) => {
    const u = left + (wx / 1000) * span;
    const v = top + (wy / 112) * height;
    if (index === 0) doc.moveTo(px(f, u), py(f, v));
    else doc.lineTo(px(f, u), py(f, v));
  });
  doc.stroke();
}

/** Přední strana karty (tmavá, se spadávkou). */
export function drawVoucherFront(doc: jsPDF, f: Frame, prize: Prize, assets: VoucherAssets) {
  const bleed = VOUCHER_BLEED_MM;
  doc.saveGraphicsState();
  doc.rect(
    f.x - bleed,
    f.y - bleed,
    VOUCHER_W * f.k + 2 * bleed,
    VOUCHER_H * f.k + 2 * bleed,
    null,
  );
  doc.clip();
  doc.discardPath();
  doc.setFillColor(...FOREST);
  doc.rect(f.x - bleed, f.y - bleed, VOUCHER_W * f.k + 2 * bleed, VOUCHER_H * f.k + 2 * bleed, "F");
  doc.setFillColor(...FOREST_2);
  polygon(doc, f, [
    [90, -3],
    [131, -3],
    [131, 75],
    [78, 75],
  ]);
  doc.setFillColor(...ORANGE);
  withOpacity(doc, 0.9, () =>
    polygon(doc, f, [
      [80, -3],
      [87, -3],
      [75, 75],
      [68, 75],
    ]),
  );
  withOpacity(doc, 0.4, () =>
    polygon(doc, f, [
      [90, -3],
      [93, -3],
      [81, 75],
      [78, 75],
    ]),
  );
  // profil: 8 mm vysoký pruh 4 mm nad spodním okrajem
  withOpacity(doc, 0.7, () => drawWave(doc, f, VOUCHER_H - 4 - 8, 8, 0.36));
  doc.restoreGraphicsState();

  // logo + název závodu
  const logoW = 35 * f.k;
  const logoH = drawLogo(doc, assets.logoDark, px(f, 6), py(f, 5), logoW, "voucher-logo-dark");
  doc.setFont(assets.display, "semibold");
  doc.setFontSize(pt(f, 11));
  doc.setTextColor(...MIST);
  const raceX = px(f, 6) + logoW + 4.5 * f.k;
  const mid = py(f, 5) + logoH / 2;
  const spacing = 0.07 * 11 * PT_MM * f.k;
  spacedText(doc, "MALÁ CENA", raceX, mid - 0.9 * f.k, spacing);
  spacedText(doc, "VELKÉ VERANDY", raceX, mid + 3.5 * f.k, spacing);

  // částka: prostor 0–73 × 23–60 jednotek návrhu
  const amount = formatThousands(prize.amount).replace(/\u202F/g, " ");
  doc.setFont(assets.display, "bold");
  let amountSize = 62;
  doc.setFontSize(pt(f, amountSize));
  doc.setFont(assets.display, "semibold");
  doc.setFontSize(pt(f, 22));
  const kcW = doc.getTextWidth("Kč");
  doc.setFont(assets.display, "bold");
  doc.setFontSize(pt(f, amountSize));
  let amountW = doc.getTextWidth(amount);
  const maxW = (73 - 6) * f.k - kcW - 2 * f.k;
  if (amountW > maxW) {
    amountSize = (amountSize * maxW) / amountW;
    doc.setFontSize(pt(f, amountSize));
    amountW = doc.getTextWidth(amount);
  }
  const capH = amountSize * PT_MM * 0.81;
  const baseline = py(f, 23 + 37 / 2) + (capH * f.k) / 2;
  const startX = px(f, 73 / 2) - (amountW + 2 * f.k + kcW) / 2;
  doc.setTextColor(255, 255, 255);
  withSkew(doc, -6, baseline, () => {
    doc.text(amount, startX, baseline);
  });
  doc.setFont(assets.display, "semibold");
  doc.setFontSize(pt(f, 22));
  doc.setTextColor(...ORANGE);
  withSkew(doc, -6, baseline, () => {
    doc.text("Kč", startX + amountW + 2 * f.k, baseline);
  });

  // umístění + kategorie (sloupec 87–123, střed 105)
  const cx = px(f, 105);
  doc.setFont(assets.display, "bold");
  doc.setFontSize(pt(f, 70));
  doc.setTextColor(255, 255, 255);
  const place = `${prize.place}.`;
  const placeBase = py(f, 28.2);
  withSkew(doc, -8, placeBase, () => {
    doc.text(place, cx - doc.getTextWidth(place) / 2, placeBase);
  });
  doc.setFont(assets.display, "semibold");
  doc.setFontSize(pt(f, 11));
  doc.setTextColor(...ORANGE);
  spacedText(doc, "MÍSTO", cx, py(f, 33.2), 0.32 * 11 * PT_MM * f.k, "center");

  const category = prize.category.toLocaleUpperCase("cs");
  const long = category.length > 6;
  const size = long ? 9.6 : 13;
  doc.setFont(assets.display, "bold");
  doc.setFontSize(pt(f, size));
  const catSpacing = 0.05 * size * PT_MM * f.k;
  const padX = (long ? 2.5 : 3.5) * f.k;
  const padY = (long ? 1.2 : 1.3) * f.k;
  const maxText = 36 * f.k - 2 * padX;
  const words = category.split(/\s+/);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && spacedWidth(doc, `${last} ${word}`, catSpacing) <= maxText) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  const lineH = size * PT_MM * 1.05 * f.k;
  const textW = Math.max(...lines.map((line) => spacedWidth(doc, line, catSpacing)));
  const pillW = textW + 2 * padX;
  const pillH = lines.length * lineH + 2 * padY;
  const pillY = py(f, 37.3);
  doc.setFillColor(...ORANGE);
  doc.roundedRect(cx - pillW / 2, pillY, pillW, pillH, 1.5 * f.k, 1.5 * f.k, "F");
  doc.setTextColor(...FOREST);
  lines.forEach((line, index) => {
    const base = pillY + padY + (index + 1) * lineH - lineH * 0.22;
    spacedText(doc, line, cx, base, catSpacing, "center");
  });
}

/** Zadní strana (bílá, stejná pro všechny poukázky). */
export function drawVoucherBack(doc: jsPDF, f: Frame, assets: VoucherAssets) {
  const cx = px(f, VOUCHER_W / 2);
  doc.setFont(assets.display, "semibold");
  doc.setFontSize(pt(f, 16));
  doc.setTextColor(...FOREST);
  spacedText(
    doc,
    "POUKÁZKA NA FINANČNÍ ODMĚNU",
    cx,
    py(f, 25.6),
    0.06 * 16 * PT_MM * f.k,
    "center",
  );
  doc.setFillColor(...ORANGE);
  doc.rect(cx - 7 * f.k, py(f, 29), 14 * f.k, 0.8 * f.k, "F");
  doc.setFont(assets.text, "normal");
  doc.setFontSize(pt(f, 10));
  doc.setTextColor(...BACK_TEXT);
  doc.text("Po skončení vyhlášení vítězů", cx, py(f, 40.2), { align: "center" });
  doc.text("vyměň tuto poukázku za hotovost.", cx, py(f, 45.3), { align: "center" });
  const logoW = 13 * f.k;
  doc.setFont(assets.display, "medium");
  doc.setFontSize(pt(f, 8));
  const urlSpacing = 0.14 * 8 * PT_MM * f.k;
  const urlW = spacedWidth(doc, "mcvv.org", urlSpacing);
  const gap = 3 * f.k;
  const left = cx - (logoW + gap + urlW) / 2;
  const logoH = logoW * (assets.logoLight.pixelHeight / assets.logoLight.pixelWidth);
  const footMid = py(f, VOUCHER_H - 6) - logoH / 2;
  drawLogo(doc, assets.logoLight, left, footMid - logoH / 2, logoW, "voucher-logo-light");
  doc.setTextColor(...ORANGE_DARK);
  spacedText(doc, "mcvv.org", left + logoW + gap, footMid + 1 * f.k, urlSpacing);
}

function cropMarks(doc: jsPDF, x: number, y: number, w: number, h: number) {
  const b = VOUCHER_BLEED_MM;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  for (const lx of [x, x + w]) {
    doc.line(lx, 8.5, lx, y - b - 2);
    doc.line(lx, y + h + b + 2, lx, A3_H - 8.5);
  }
  for (const ly of [y, y + h]) {
    doc.line(8.5, ly, x - b - 2, ly);
    doc.line(x + w + b + 2, ly, A3_W - 8.5, ly);
  }
}

/**
 * Vykreslí poukázky do dokumentu A3 naležato (dokument musí mít první stránku prázdnou A3).
 * `backs`: za každou přední stranu přidá rub (oboustranný tisk).
 */
export function drawVouchers(
  doc: jsPDF,
  prizes: readonly Prize[],
  assets: VoucherAssets,
  options: { backs: boolean; label: string },
) {
  const k = VOUCHER_SCALE;
  const w = VOUCHER_W * k;
  const h = VOUCHER_H * k;
  const x = (A3_W - w) / 2;
  const y = (A3_H - h) / 2;
  const frame = { x, y, k };
  const slug = (text: string) => {
    doc.setFont(assets.text, "normal");
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(text, 24, 10);
  };
  prizes.forEach((prize, index) => {
    if (index > 0) doc.addPage([A3_W, A3_H], "landscape");
    drawVoucherFront(doc, frame, prize, assets);
    cropMarks(doc, x, y, w, h);
    slug(
      `${options.label} · poukázka ${index + 1}/${prizes.length} · ${prize.category} ${prize.place}. místo · oříznout podle značek`,
    );
    if (options.backs) {
      doc.addPage([A3_W, A3_H], "landscape");
      drawVoucherBack(doc, frame, assets);
      cropMarks(doc, x, y, w, h);
      slug(`${options.label} · poukázka ${index + 1}/${prizes.length} · ZADNÍ strana (rub)`);
    }
  });
}

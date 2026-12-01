import { readFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { prisma } from "@/lib/db/client";
import { RECEIPT_FONT_DIR } from "@/lib/receipts/fonts";
import { comparePersonalBest, rankOfficialResults } from "@/lib/runner/ranks";
import { isPublicYear } from "@/lib/testmode/public-year";

import { igCardIsNewPersonalBest, type IgCardData } from "./ig-card-core";

export type IgCardFonts = { regular: ArrayBuffer; bold: ArrayBuffer };

let fontCache: Promise<IgCardFonts> | null = null;

export function loadIgCardFonts(rootDir: string = process.cwd()): Promise<IgCardFonts> {
  if (!fontCache) {
    const read = (name: string) =>
      readFile(path.join(rootDir, RECEIPT_FONT_DIR, name)).then((buf) =>
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      );
    fontCache = Promise.all([read("DejaVuSans.ttf"), read("DejaVuSans-Bold.ttf")])
      .then(([regular, bold]) => ({ regular, bold }))
      .catch((error: unknown) => {
        fontCache = null;
        throw error;
      });
  }
  return fontCache;
}

const PHOTO_WIDTH = 640;
const PHOTO_HEIGHT = 800;

export async function loadIgCardData(runnerId: string, year: number): Promise<IgCardData | null> {
  if (!isPublicYear(year) || !/^[0-9]{8}$/.test(runnerId)) return null;
  const official = await prisma.result.findMany({
    where: { year },
    select: { runnerId: true, runnerName: true, categoryId: true, time: true },
  });
  const row = official.find((item) => item.runnerId === runnerId);
  if (!row) return null;

  const ranks = rankOfficialResults(official).get(runnerId);
  if (!ranks) return null;

  const [previous, category, runner, photo] = await Promise.all([
    prisma.result.aggregate({
      where: { runnerId, year: { not: year } },
      _min: { time: true },
    }),
    prisma.category.findUnique({ where: { id: row.categoryId }, select: { name: true } }),
    row.runnerName?.trim()
      ? Promise.resolve(null)
      : prisma.runner.findUnique({ where: { id: runnerId }, select: { name: true } }),
    prisma.runnerPhoto.findFirst({
      where: { runnerId, photo: { year, hasImage: true } },
      orderBy: { photoId: "asc" },
      select: { photo: { select: { image: true } } },
    }),
  ]);

  const comparison = comparePersonalBest(row.time, previous._min.time ?? null);
  return {
    year,
    runnerId,
    name: row.runnerName?.trim() || runner?.name || runnerId,
    time: row.time,
    categoryName: category?.name ?? row.categoryId,
    ranks,
    isNewPersonalBest: igCardIsNewPersonalBest(comparison.kind),
    photoDataUrl: photo?.photo.image ? await photoDataUrl(photo.photo.image) : null,
  };
}

async function photoDataUrl(image: Uint8Array | Buffer): Promise<string | null> {
  try {
    const png = await sharp(image)
      .rotate()
      .resize(PHOTO_WIDTH, PHOTO_HEIGHT, { fit: "cover", position: "centre" })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

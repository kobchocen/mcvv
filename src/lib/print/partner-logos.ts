import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import sharp from "sharp";

import { prisma } from "@/lib/db/client";
import { partnerLogoSrc } from "@/lib/partners/logos";

import { BIB_PARTNER_CATEGORIES } from "./bibs-core";
import type { BibLogo } from "./render-bibs";

/** Výška rastru loga v px (pruh 305 px na A5 @300 dpi, 2× pro ostrost). */
const LOGO_HEIGHT_PX = 610;

async function logoBytes(row: {
  image: string | null;
  logo: Uint8Array | null;
  logoType: string | null;
}): Promise<Buffer | null> {
  if (row.logo && row.logoType) {
    return Buffer.from(row.logo);
  }
  const src = partnerLogoSrc(row.image);
  if (!src) {
    return null;
  }
  return readFile(join(process.cwd(), "public", src));
}

/** Logo (PNG/JPEG/WebP/SVG) → PNG s průhledností, pevná výška; null při chybě. */
export async function rasterizeLogo(input: Buffer): Promise<BibLogo | null> {
  try {
    const { data, info } = await sharp(input, { density: 600 })
      .trim({ threshold: 4 })
      .resize({ height: LOGO_HEIGHT_PX, withoutEnlargement: false })
      .png()
      .toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  } catch (error) {
    console.error("[print] partner logo rasterize failed", error);
    return null;
  }
}

const RASTER_CACHE_MAX = 64;
const rasterCache = new Map<string, Promise<BibLogo | null>>();

/**
 * Rastr loga s cache v paměti procesu, klíč je otisk bajtů (změna loga v adminu = nový klíč).
 * Dřív se při každém tisku rastrovalo všech ~18 log znovu (sharp, density 600, trim), což na
 * lokálním M4 zabralo ~1,3 s a v kontejneru s 1 vCPU několik sekund i pro jediné číslo.
 */
export function rasterizeLogoCached(input: Buffer): Promise<BibLogo | null> {
  const key = createHash("sha1").update(input).digest("hex");
  const hit = rasterCache.get(key);
  if (hit) {
    return hit;
  }
  const pending = rasterizeLogo(input).then((logo) => {
    if (!logo) {
      rasterCache.delete(key);
    }
    return logo;
  });
  if (rasterCache.size >= RASTER_CACHE_MAX) {
    const oldest = rasterCache.keys().next().value;
    if (oldest !== undefined) {
      rasterCache.delete(oldest);
    }
  }
  rasterCache.set(key, pending);
  return pending;
}

/**
 * Aktivní partneři kategorie 1 a 2 ve stejném pořadí jako na webu (kategorie, pořadí, id).
 * Logo bere nahrané v adminu (včetně SVG), jinak statický soubor z public/partners.
 */
export async function loadBibPartnerLogos(): Promise<{ name: string; logo: BibLogo }[]> {
  const rows = await prisma.sponsor.findMany({
    where: { active: true, category: { in: [...BIB_PARTNER_CATEGORIES] } },
    orderBy: [{ category: "asc" }, { order: "asc" }, { id: "asc" }],
    select: { id: true, name: true, image: true, logo: true, logoType: true },
  });
  const loaded = await Promise.all(
    rows.map(async (row) => {
      const bytes = await logoBytes(row).catch(() => null);
      const logo = bytes ? await rasterizeLogoCached(bytes) : null;
      return logo ? { name: row.name?.trim() || `Partner ${row.id}`, logo } : null;
    }),
  );
  return loaded.filter((item): item is { name: string; logo: BibLogo } => item !== null);
}
